import {beanVisibility} from './bean-visibility';
import {generalFeedFilter,generalFeedVisibility,tipVisibilityKey} from './feed-visibility';
import {releaseWithdrawnIdentifiers} from './member-rejoin';
import {randomUUID} from 'crypto';
import {promotionActive} from './advertising-use';
import {GUEST_PREFIX,guestCutoff,guestIpHash,guestProfile,isGuestId} from './guest-policy';
import {ensureGuestLiker,GUEST_LIKE_IP_HOURLY,GUEST_LIKE_POST_IP_DAILY} from './guest-like';
import {requestContext} from './request-context';
import {postSearchIndexable} from './search-index-policy';
import {paidBadges,paidBadgeStatus,setPaidBadgeVisibility} from './paid-badge';
import {foundingBadgeVisible,foundingBadgeStatus,claimFoundingBadge,setFoundingBadgeVisibility} from './founding-badge';
import {profileHandle,handleTaken,lockHandlePolicy} from './handles';
import {categoryView,categoryOrder,sensitiveFeedId} from './category-catalog';
import {notifyPost} from './post-notices';
import {postSupporterCount} from './post-supporters';
import {recordMarketingChoice} from './marketing.service';
import {marketingRewardOn,marketingRewardEligible,MARKETING_REWARD} from './marketing-reward';
import {adultContentBlocked,isBeta,livePayments,manualPayouts} from './beta-policy';
import {LegalDocumentsService} from './legal-documents';
import {isFranchiseMedia} from './franchise-costume';
import {ConfigService} from '@nestjs/config';
import {signupPolicy} from './signup-policy';
import {billingMethodView} from './billing-failures';
import {appendAudit,auditChange} from './audit';
import {enqueueOperation} from './operations-events';
import {Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {assertNewPassword,digest,hashPassword,matchesPassword} from '../auth/local/credentials';
import {reject,text,dateOnly} from './http';
import {postGiftProof,postGiftThumbnails} from './post-signup-gift';
import {officialAccountId} from './official-trial-comments';
import {profileOpenPost,signupGated} from './signup-gate';
import {reviewHoursHidden,reviewHoursNotice} from './review-hours';
import {memberNoticeLabels,notifyMember} from './member-notices';
const preferences=(p:any)=>({contentAlert:p?.content_alert??true,messageAlert:p?.message_alert??true,marketingAlert:p?.marketing_alert??false,showActivity:p?.show_activity??true,allowSearch:p?.allow_search??true,showFollowers:p?.show_followers??true,showFollowing:p?.show_following??true});
// Stored notification kinds shown as the Korean filter labels of the notifications page.
const notificationLabels:Record<string,string>={video_pending:'AI 영상',video_ready:'AI 영상',video_failed:'AI 영상',subscription:'멤버십',comment:'댓글',message:'메시지',content:'새 게시물',settlement:'정산',media:'게시물 처리',ai_credit:'AI 이용권','bean-promotion':'콩',...memberNoticeLabels};
@Injectable()
export class PlatformService {
 constructor(public db:PrismaService,private legal:LegalDocumentsService=new LegalDocumentsService(),private config:ConfigService=new ConfigService()){}
 paidBadge(member:string){return paidBadgeStatus(this.db,member);}
 paidVisibility(member:string,input:any){return setPaidBadgeVisibility(this.db,member,input);}
 foundingBadge(member:string){return foundingBadgeStatus(this.db,member);}
 claimBadge(member:string,input:any){return claimFoundingBadge(this.db,member,input);}
 badgeVisibility(member:string,input:any){return setFoundingBadgeVisibility(this.db,member,input);}
 beta(){return isBeta(this.config);}
 adultBlocked(){return adultContentBlocked(this.config);}
 paymentSwitches(){return{livePayments:livePayments(this.config),manualPayouts:manualPayouts(this.config)};}
 async creator(id:string){const c=await this.db.creator.findFirst({where:{OR:[{user_id:id},{id},{handle:id}]}});if(!c)reject(404,'CREATOR_NOT_FOUND','크리에이터를 찾을 수 없습니다.');return c;}
 // Profile post lists accept a creator id/handle or, since 2026-11-15, a member id/handle (members may post).
 async postAuthor(id:string){const c=await this.db.creator.findFirst({where:{OR:[{user_id:id},{id},{handle:id}]},select:{user_id:true}});if(c)return c.user_id;const m=await this.db.member.findFirst({where:{enabled:true,OR:[{id},{preferred_username:id}]},select:{id:true}});if(!m)reject(404,'CREATOR_NOT_FOUND','프로필을 찾을 수 없습니다.');return m.id;}
 // Authors whose posts must not reach the feed or search: inactive creators and disabled members.
 async hiddenAuthors(){const [inactive,disabled]=await Promise.all([this.db.creator.findMany({where:{is_active:false},select:{user_id:true}}),this.db.member.findMany({where:{enabled:false},select:{id:true}})]);return [...inactive.map(c=>c.user_id),...disabled.map(m=>m.id)];}
 async requireCreator(id:string){const c=await this.db.creator.findUnique({where:{user_id:id}});if(!c)reject(403,'CREATOR_REQUIRED','크리에이터 등록이 필요합니다.');return c;}
 async member(id:string){const m=await this.db.member.findUnique({where:{id}});if(!m?.enabled)reject(404,'MEMBER_NOT_FOUND','사용자를 찾을 수 없습니다.');return m;}
 async access(post:any,viewer?:string,db:any=this.db){
   // Operator-hidden posts (terms §8) stay visible only to their author.
   if(post.hidden_at)return viewer===post.user_sub;
   if(reviewHoursHidden(post,viewer,officialAccountId(this.config)))return false;
   if(adultContentBlocked(this.config)&&post.is_sensitive)return false;if(viewer===post.user_sub)return true;
   // Only posts published under the earlier notice have a 24-hour limit.
   if(isGuestId(post.user_sub))return post.status==='PUBLISHED'&&!post.is_deleted&&post.is_public&&!post.is_membership&&!post.is_sensitive&&!!post.published_at&&(post.guest_ongoing_public===true||post.published_at>guestCutoff())&&(!post.publish_end_at||post.publish_end_at>new Date())&&(!post.publish_start_at||post.publish_start_at<=new Date());if(post.is_sensitive){if(!viewer)return false;const member=await db.member.findUnique({where:{id:viewer}});if(!member?.identity_hash||!await db.identityProof.findFirst({where:{identity_hash:member.identity_hash,adult_verified:true,consumed_at:{not:null}}}))return false;}
   const creator=await db.creator.findUnique({where:{user_id:post.user_sub}});
   // 2026-11-15: a non-creator member's post is readable while the author account is enabled; it is always public (never membership).
   const author=creator?null:await db.member.findUnique({where:{id:post.user_sub},select:{enabled:true}});
   if((!creator&&!author?.enabled)||post.status!=='PUBLISHED'||post.is_deleted||!post.is_public||post.publish_start_at&&post.publish_start_at>new Date()||post.publish_end_at&&post.publish_end_at<=new Date())return false;
   if(!creator)return !post.is_membership;
   if(!post.is_membership&&creator.is_active)return true;if(!viewer)return false;
   const subscriptions=await db.subscription.findMany({where:{subscriber_id:viewer,status:{in:['ONGOING','CANCELLED']},started_at:{lte:new Date()},ended_at:{gt:new Date()},membership_item:{creator_id:post.user_sub}}});
   return subscriptions.some(s=>{if(!post.is_membership)return true;const snapshot=s.plan_snapshot as any;return post.access_plan_id?s.membership_item_id===post.access_plan_id:Number.isSafeInteger(snapshot?.rank)&&snapshot.rank>=1&&Number.isSafeInteger(post.membership_level)&&post.membership_level>=1&&snapshot.rank>=post.membership_level;});
 }
 plan(p:any){return{id:p.id,name:p.name,price:Number(p.price),rank:p.level,benefits:this.benefits(p.benefits),version:p.version,image:p.image||undefined,description:p.description||undefined,available:p.is_active&&!p.is_deleted,entitlementMode:'tier'};}
 benefits(raw:string){try{const values=JSON.parse(raw);if(Array.isArray(values))return values;}catch{}return raw.split(',').map(s=>s.trim()).filter(Boolean);}
 // Serialize paid content and refund claims under the same member lock. Never trust a browser view beacon.
 async consumeContent(post:any,viewer?:string){
  if(!viewer||viewer===post.user_sub||!post.is_membership)return this.access(post,viewer);
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM members WHERE id=${viewer} FOR UPDATE`;
   if(!await this.access(post,viewer,tx))return false;
   const plans=await tx.membershipItem.findMany({where:{creator_id:post.user_sub},select:{id:true}}),now=new Date();
   const where={member_id:viewer,membership_id:{in:plans.map(p=>p.id)},period_start:{lte:now},period_end:{gt:now}};
   if(await tx.checkoutOrder.count({where:{...where,status:'refunding'}}))return false;
   await tx.checkoutOrder.updateMany({where:{...where,status:'paid',content_accessed_at:null},data:{content_accessed_at:now}});
   return true;
  });
 }
 async post(p:any,viewer?:string,expose=true,signupOpen=false){const allowed=expose?await this.consumeContent(p,viewer):(!p.is_membership&&await this.access(p,viewer)),c=await this.db.creator.findUnique({where:{user_id:p.user_sub}});// A converting iPhone video stays in place as `processing` so viewers see an "optimizing" notice instead of a gap (2026-11-01).
   // 2026-11-13: a photo still being watermarked is listed with processing:true like a video, so the post shows a processing
   // placeholder instead of silently dropping the photo; the file URL is only fetched once processing ends.
   // 2026-12-08 user decision (회원 게시물 가입 유도): a signed-out visitor (guest trial included) gets only a server-blurred preview of a
   // member's photos/videos; guest-trial posts and the official account stay open. The original file is refused too (media.controller).
   const signupGate=!signupOpen&&!p.guest_visible&&signupGated(p.user_sub,viewer,officialAccountId(this.config));
   const media=allowed?p.medias.filter((x:any)=>!x.is_deleted&&!x.media.is_deleted&&['COMPLETED','PROCESSING'].includes(x.media.processing_status)).map((x:any)=>({type:x.media.type==='VIDEO'?'video':'image',url:`/api/v1/media/${x.media.id}/${signupGate?'signup-preview':'file'}`,...(x.media.metadata?.sensitivePhoto===true?{sensitivePhoto:true}:{}),...(x.media.processing_status==='PROCESSING'?{processing:true}:{}),...((x.media.metadata as any)?.aiGenerated===true?{aiGenerated:true}:{}),...(x.media.metadata?.christmasCostume===true?{christmasCostume:true}:{}),...(isFranchiseMedia(x.media.metadata)?{franchiseCostume:true}:{}) })):[];
   // 2026-11-18: a post with a game/anime costume photo takes no post tips (tipsEnabled false) and says why (commercialRestricted).
   const guestAuthor=isGuestId(p.user_sub),pref=guestAuthor?null:await this.db.accountPreference.findUnique({where:{member_id:p.user_sub},select:{allow_search:true}});
   const searchIndexable=!p.review_hours_hidden&&postSearchIndexable(p,{guest:guestAuthor,allowSearch:pref?.allow_search!==false,creatorActive:c?!!c.is_active:null},media);
   const commercialRestricted=p.medias.some((x:any)=>!x.is_deleted&&!x.media.is_deleted&&isFranchiseMedia(x.media.metadata));
   return{...(reviewHoursNotice(p,viewer,officialAccountId(this.config))?{reviewHoursNotice:true}:{}),...(signupGate&&media.length?{signupGate:true,...(this.config.get('BEAN_LEDGER_ENABLED')==='true'?{postGiftProof:postGiftProof(this.config.get('LOCAL_AUTH_SECRET'),p.id,p.user_sub)}:{})}:{}),id:p.id,creatorId:p.user_sub,category:p.category?.name??null,title:p.title,body:allowed?p.content:'',image:media.find((x:any)=>x.type==='image'&&!x.sensitivePhoto)?.url||'',position:'center',media,likes:p.like_count,comments:p.comment_count,views:p.total_view_count,supporterCount:await postSupporterCount(this.db,p.id),tipsEnabled:!!c&&p.allow_tips!==false&&!commercialRestricted,commercialRestricted,searchIndexable,requiredRank:p.is_membership?p.membership_level||1:0,requiredPlanId:p.access_plan_id||undefined,time:p.created_at.toISOString(),commentsEnabled:(c?!!c.comments_enabled:true)&&p.allow_comments,canComment:!!viewer&&!isGuestId(viewer)&&allowed&&(((c?!!c.comments_enabled:true)&&p.allow_comments)||this.officialOnTrial(p,viewer)),canAccess:allowed};}
 async bootstrap(viewer?:string,collection?:string,guestLiker?:string){
   const feedFilter=await generalFeedFilter(this.db);
   const [creators,plans,posts,documents]=await Promise.all([
    this.db.creator.findMany({where:{is_active:true},include:{category:true},take:100}),this.db.membershipItem.findMany({where:{is_deleted:false},take:500}),
    this.db.posting.findMany({where:{...feedFilter,status:'PUBLISHED',is_deleted:false,hidden_at:null,is_public:true,OR:[{publish_start_at:null},{publish_start_at:{lte:new Date()}}],AND:[{OR:[{publish_end_at:null},{publish_end_at:{gt:new Date()}}]}]},include:{category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}},orderBy:{published_at:'desc'},take:100}),
    this.db.serviceDocument.findMany({where:{published:true,kind:{not:"creator_notice"}},orderBy:{updated_at:'desc'}})
   ]);
   const sharedProfiles=await this.db.userProfile.findMany({where:{user_id:{in:[...creators.map(c=>c.user_id),...(viewer?[viewer]:[])]}}});
   const profilesByMember=new Map(sharedProfiles.map(p=>[p.user_id,p]));
   const badges=await paidBadges(this.db,[...creators.map(c=>c.user_id),...(viewer?[viewer]:[])]);
   const mappedCreators=await Promise.all(creators.map(async c=>{const m=await this.db.member.findUnique({where:{id:c.user_id}});if(!m?.enabled)return null;const pref=await this.db.accountPreference.findUnique({where:{member_id:c.user_id}});return{id:c.user_id,name:c.display_name||m.nickname,handle:c.handle||m.preferred_username,tags:c.category?[c.category.name]:[],image:c.avatar||m.picture||'',position:'center',cover:c.cover||'',bio:profilesByMember.get(c.user_id)?.bio||'',about:c.about||'',links:c.links||{},followersPublic:pref?.show_followers!==false,followingPublic:pref?.show_following!==false,followers:viewer===c.user_id||pref?.show_followers!==false?String(await this.db.userFollow.count({where:{following_id:c.user_id,deleted_at:null}})):'',followerCount:viewer===c.user_id||pref?.show_followers!==false?await this.db.userFollow.count({where:{following_id:c.user_id,deleted_at:null}}):undefined,followingCount:pref?.show_following===false?undefined:await this.db.userFollow.count({where:{follower_id:c.user_id,deleted_at:null}}),promoted:promotionActive(c),isPaidMember:!!m&&badges.get(m.id)===true,isFoundingMember:foundingBadgeVisible(m),isVerified:c.is_verified===true,isCreator:true,searchable:pref?.allow_search!==false};}));

   const emptyViewer={name:'',handle:'',bio:'',image:''};
   const user=viewer?await this.member(viewer):null,pref=viewer?await this.db.accountPreference.findUnique({where:{member_id:viewer}}):null,profile=viewer?profilesByMember.get(viewer):null;
   const [follows,likes,saves,subs,notifications,blocks,tickets,methods]=viewer?await Promise.all([
    this.db.userFollow.findMany({where:{follower_id:viewer,deleted_at:null}}),this.db.postingLike.findMany({where:{user_id:viewer,is_deleted:false}}),this.db.savedPost.findMany({where:{member_id:viewer}}),
    this.db.subscription.findMany({where:{subscriber_id:viewer},include:{membership_item:true}}),this.db.memberNotification.findMany({where:{member_id:viewer},orderBy:{created_at:'desc'}}),this.db.memberBlock.findMany({where:{member_id:viewer}}),this.db.supportTicket.findMany({where:{member_id:viewer},orderBy:{created_at:'desc'}}),this.db.billingMethod.findMany({where:{member_id:viewer,deleted_at:null}})
   ]):[[],[],[],[],[],[],[],[]];
   const exposed=new Set(collection==='saved'?saves.map(s=>s.posting_id):collection==='liked'?likes.map(l=>l.posting_id):[]);
   const mappedPosts=await Promise.all(posts.filter(p=>creators.some(c=>c.user_id===p.user_sub)&&!this.reviewHidden(p,viewer)).map(p=>this.post(p,viewer,exposed.has(p.id))));
   const failedOrders=viewer?await this.db.checkoutOrder.findMany({where:{member_id:viewer,subscription_id:{in:subs.map(s=>s.id)},status:'failed'},select:{subscription_id:true,failure_code:true,retry_at:true},orderBy:{created_at:'desc'}}):[];
   const subscriptions=subs.map((s:any)=>({id:s.id,creatorId:s.membership_item.creator_id,planId:s.membership_item_id,renewalPending:s.auto_renew&&s.status==='ONGOING'&&!!s.next_billing_date&&s.next_billing_date<=new Date(),billingIssue:s.auto_renew&&s.payment_failure_count>0?(methods.find(m=>m.id===s.billing_method_id)?.unavailable_at||!methods.some(m=>m.id===s.billing_method_id)?'action_required':'retrying'):undefined,retryAt:s.auto_renew?failedOrders.find(o=>o.subscription_id===s.id)?.retry_at?.toISOString():undefined,status:!s.ended_at||s.ended_at<=new Date()?'expired':s.auto_renew?'active':'cancelled',renewAt:dateOnly(s.ended_at||s.next_billing_date||s.started_at),price:Number(s.amount),planSnapshot:s.plan_snapshot||{id:s.membership_item_id,name:'가입 조건 확인 필요',price:Number(s.amount),rank:0,benefits:[],version:0,available:false}}));
   const orders=viewer?await this.db.checkoutOrder.findMany({where:{member_id:viewer,status:{in:['paid','refunding','refunded']}},orderBy:{created_at:'desc'}}):[],entries=await this.db.revenueEntry.findMany({where:{order_id:{in:orders.map(o=>o.id)}}});const paymentHistory=orders.map(o=>({orderId:o.id,paidAt:dateOnly(entries.find(e=>e.order_id===o.id)?.created_at||o.created_at),paymentStatus:o.status,creatorId:(o.snapshot as any).creatorId,planId:o.membership_id,status:'active',renewAt:dateOnly(o.created_at),price:o.amount,planSnapshot:o.snapshot}));
   const messages=viewer?await this.inbox(viewer):{};for(const id of [...follows.map(f=>f.following_id),...subscriptions.filter(s=>s.status!=='expired').map(s=>s.creatorId)])messages[id]??=[];
   const referenced=new Set<string>([...follows.map(f=>f.following_id),...subscriptions.map(s=>s.creatorId),...paymentHistory.map(p=>p.creatorId),...Object.keys(messages),...notifications.filter(n=>n.actor_id).map(n=>n.actor_id)]);
   for(const id of referenced){if(!mappedCreators.some(c=>c?.id===id)){if(isGuestId(id)){mappedCreators.push(guestProfile(id) as any);continue;}const m=await this.db.member.findUnique({where:{id}});if(m?.enabled)mappedCreators.push(await this.publicProfile(id,viewer) as any);}}
   if(viewer){const ids=[...new Set([...saves.map(s=>s.posting_id),...likes.map(l=>l.posting_id)])].filter(id=>!mappedPosts.some(p=>p.id===id));const collected=await this.db.posting.findMany({where:{...(collection==='liked'||collection==='saved'?{}:feedFilter),id:{in:ids},is_deleted:false,hidden_at:null,is_public:true,status:'PUBLISHED'},include:{category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}}});for(const p of collected.filter(p=>!this.reviewHidden(p,viewer))){let author:any=null;if(!mappedCreators.some(c=>c?.id===p.user_sub)){author=await this.db.member.findUnique({where:{id:p.user_sub}});/* 2026-11-24: withdrawn accounts are kept (flag only), so their saved/liked posts are left out. */if(author&&!author.enabled)continue;}mappedPosts.push(await this.post(p,viewer,exposed.has(p.id)));if(author?.enabled)mappedCreators.push(await this.publicProfile(p.user_sub,viewer) as any);}}

   const creatorPlans:Record<string,any[]>={};plans.forEach(p=>{(creatorPlans[p.creator_id]??=[]).push(this.plan(p));});
   const categoryRows=await this.db.creatorCategory.findMany({where:{is_deleted:false},orderBy:[...categoryOrder]});
   const activeCategories=categoryRows.filter(c=>c.is_active),roomIndex=activeCategories.findIndex(c=>c.id===sensitiveFeedId);
   // 2026-11-18: what the signup form and the settings toggle may promise for advertising consent (null while beans are off).
   const signup=signupPolicy(this.config);
   const marketingReward=marketingRewardOn(this.config)?{...MARKETING_REWARD,eligible:viewer?await marketingRewardEligible(this.db,viewer):true}:null;
   const thumbs=await postGiftThumbnails(this.db,viewer,notifications);
   return{tipsVisible:(await generalFeedVisibility(this.db,tipVisibilityKey)).visible,beanSupport:this.config.get('BEAN_LEDGER_ENABLED')==='true'&&(await beanVisibility(this.db)).visible,marketingReward,data:{creators:mappedCreators.filter(Boolean),plans:[],creatorPlans,posts:mappedPosts,notifications:notifications.map((n:any)=>({...(n.type==='bean-promotion'&&thumbs.has(n.path)?{postThumbnail:thumbs.get(n.path)}:{}),id:n.id,creatorId:n.actor_id,type:notificationLabels[n.type]||n.type,text:n.text,time:n.created_at.toISOString(),href:`/service${n.path}`})),paymentHistory,messages,faqs:documents.filter(d=>d.kind==='faq').map(d=>({question:d.title,answer:(d.content as any).body||''})),sensitiveFeed:roomIndex<0?null:{label:activeCategories[roomIndex].name,index:roomIndex,iconUrl:categoryView(activeCategories[roomIndex]).iconUrl},categories:activeCategories.filter(c=>c.id!==sensitiveFeedId).map(c=>c.name),categoryIcons:Object.fromEntries(categoryRows.map(c=>[c.name,categoryView(c).iconUrl])),followers:viewer?await this.followers(viewer):[]},viewer:user?{name:user.nickname,handle:user.preferred_username,bio:profile?.bio||'',image:user.picture||'',cover:profile?.cover||'',isPaidMember:badges.get(user.id)===true,isFoundingMember:foundingBadgeVisible(user),isVerified:(await this.db.creator.findUnique({where:{user_id:user.id}}))?.is_verified===true}:emptyViewer,signedIn:!!viewer,ownCreatorIds:viewer&&await this.db.creator.findUnique({where:{user_id:viewer}})?[viewer]:[],viewerId:viewer||null,following:follows.map((f:any)=>f.following_id),liked:(!viewer&&guestLiker?await this.db.postingLike.findMany({where:{user_id:guestLiker,is_deleted:false},select:{posting_id:true}}):likes).map((l:any)=>l.posting_id),saved:saves.map((s:any)=>s.posting_id),subscriptions,read:notifications.filter((n:any)=>n.read_at).map((n:any)=>n.id),messagesByCreator:messages,messageContacts:viewer?await this.messageContacts(Object.keys(messages)):[],commentsByPost:{},account:{email:user?.email||'',...(user?{identityVerified:!!user.identity_hash}:{}),stats:{posts:viewer?await this.db.posting.count({where:{user_sub:viewer,is_deleted:false,status:'PUBLISHED'}}):0,followers:viewer?await this.db.userFollow.count({where:{following_id:viewer,deleted_at:null}}):0},preferences:preferences(pref),blockedCreatorIds:blocks.map((b:any)=>b.target_id),paymentMethods:methods.map(billingMethodView),tickets:tickets.map((t:any)=>({id:t.id,category:t.category,title:t.title,message:t.message,statusLabel:t.status==='answered'?'답변 완료':'답변 대기',reply:t.reply||undefined})),inquiryCategories:['계정','구독·결제','콘텐츠','기타'],banner:null,policies:{terms:'/service/legal/terms',privacy:'/service/legal/privacy'},agreements:this.legal.signup(),signupRequirements:{identityRequired:signup.identityRequired,inviteOnly:signup.inviteOnly,phoneRequired:signup.phoneRequired},guidance:{support:'평일10~18시 · 2영업일 내 첫 답변 목표',...(signup.inviteOnly?{signup:'초대된 이메일로 참여하는 베타(2026년 11월까지)입니다. 일반 콘텐츠와 테스트 결제만 제공합니다.'}:{})}}};
 }
 async followers(member:string){const follows=await this.db.userFollow.findMany({where:{following_id:member,deleted_at:null}});const badges=await paidBadges(this.db,follows.map(f=>f.follower_id));return Promise.all(follows.map(async f=>{const m=await this.db.member.findUnique({where:{id:f.follower_id}});return{id:f.follower_id,name:m?.enabled?m.nickname:'탈퇴한 사용자',handle:m?.enabled?m.preferred_username:'',image:m?.enabled?m.picture||'':'',isPaidMember:!!m&&badges.get(m.id)===true,isFoundingMember:foundingBadgeVisible(m),isVerified:!!m?.enabled&&(await this.db.creator.findUnique({where:{user_id:f.follower_id}}))?.is_verified===true};}));}
 async follow(member:string,target:string,enabled:boolean){await this.member(target);if(member===target)reject(400,'SELF_FOLLOW','자신을 팔로우할 수 없습니다.');await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;const prior=await tx.userFollow.findUnique({where:{follower_id_following_id:{follower_id:member,following_id:target}}});if((!!prior&&!prior.deleted_at)===enabled)return;await tx.userFollow.upsert({where:{follower_id_following_id:{follower_id:member,following_id:target}},create:{follower_id:member,following_id:target,deleted_at:enabled?null:new Date()},update:{deleted_at:enabled?null:new Date(),...(enabled?{followed_at:new Date()}:{})}});await tx.followEvent.create({data:{follower_id:member,following_id:target,enabled}});});return{message:enabled?'팔로우했습니다.':'팔로우를 해제했습니다.'};}
 async reaction(member:string,id:string,kind:'like'|'save',enabled:boolean){const p=await this.db.posting.findUnique({where:{id}});if(!p||!await this.consumeContent(p,member))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');
   if(kind==='save'){if(enabled)await this.db.savedPost.upsert({where:{member_id_posting_id:{member_id:member,posting_id:id}},create:{member_id:member,posting_id:id},update:{}});else await this.db.savedPost.deleteMany({where:{member_id:member,posting_id:id}});}
   else await this.setLike(id,member,enabled);return{message:'저장했습니다.'};}
 private setLike(id:string,user:string,enabled:boolean){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM postings WHERE id=${id} FOR UPDATE`;await tx.postingLike.upsert({where:{posting_id_user_id:{posting_id:id,user_id:user}},create:{posting_id:id,user_id:user,is_deleted:!enabled},update:{is_deleted:!enabled}});await tx.$executeRaw`UPDATE postings SET like_count=${await tx.postingLike.count({where:{posting_id:id,is_deleted:false}})} WHERE id=${id}`/* 2026-11-22: keeps 최근 수정 */;});}
 /** 2026-12-09: signed-out like (guest-like.ts). Same post access as a signed-out viewer; network limits before any write. */
 async guestLike(req:any,res:any,id:string,enabled:boolean,limiter:{limit(key:string,max:number,seconds:number):Promise<unknown>}){
  const p=await this.db.posting.findUnique({where:{id}});if(!p||!await this.consumeContent(p,undefined))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');
  const ip=guestIpHash(this.config,requestContext.getStore()?.ip);await limiter.limit('guest-like-ip:'+ip,GUEST_LIKE_IP_HOURLY,3600);
  const liker=ensureGuestLiker(req,res,this.config);
  if(enabled){const had=await this.db.postingLike.findUnique({where:{posting_id_user_id:{posting_id:id,user_id:liker}}});if(!had||had.is_deleted)await limiter.limit(`guest-like-post-ip:${id}:${ip}`,GUEST_LIKE_POST_IP_DAILY,86400);}
  await this.setLike(id,liker,enabled);return{message:'저장했습니다.'};
 }
 async comments(postId:string,viewer?:string,parentId?:string,offset?:number){const p=await this.db.posting.findUnique({where:{id:postId}});if(!p||!await this.consumeContent(p,viewer))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');const closed=await this.commentsClosed(p);
   // 2026-11-24: on a post with comments closed (e.g. an AI trial post) only the official account's operator comments are listed, without replies.
   if(closed&&parentId)return[];
   // Replies of a deleted comment remain readable under its placeholder; new replies to it are refused in addComment.
   if(parentId&&!await this.db.comment.findFirst({where:{id:parentId,posting_id:postId,parent_id:null,hidden:false}}))reject(404,'COMMENT_NOT_FOUND','댓글을 찾을 수 없습니다.');
   const rows=await this.db.comment.findMany({where:this.commentWhere(postId,parentId,closed),include:{_count:{select:{likes:{where:{is_deleted:false}}}},likes:{where:{user_id:viewer||'',is_deleted:false},select:{id:true}}},orderBy:[{created_at:'asc'},{id:'asc'}],...(offset===undefined?{}:{skip:offset,take:10})});const badges=await paidBadges(this.db,rows.map(row=>row.author_id));return Promise.all(rows.map(async row=>{const replyCount=parentId?undefined:await this.db.comment.count({where:{parent_id:row.id,is_deleted:false,hidden:false}});
     // A deleted comment stays only as a placeholder for its remaining replies; author and body are not exposed.
     if(row.is_deleted)return{id:row.id,deleted:true,author:{name:'',image:'',isVerified:false},body:'',time:row.created_at.toISOString(),mentions:[],replyCount};
     const m=await this.db.member.findUnique({where:{id:row.author_id}});return{id:row.id,author:{name:m?.enabled?m.nickname:'탈퇴한 사용자',image:m?.enabled?m.picture||'':'',isPaidMember:!!m&&badges.get(m.id)===true,isFoundingMember:foundingBadgeVisible(m),isVerified:!!m?.enabled&&(await this.db.creator.findUnique({where:{user_id:row.author_id}}))?.is_verified===true},body:row.content,time:row.created_at.toISOString(),likes:row._count.likes,liked:row.likes.length>0,fromCreator:row.author_id===p.user_sub,mentions:await this.mentionView(row.mentions),...(row.official_by?{official:true}:{}),...(row.edited_at?{edited:true}:{}),...(viewer&&row.author_id===viewer?{own:true}:{}),...(parentId?{}:{replyCount})};}));}
 // 2026-11-24 user request ("여기서 쓸 수 있게 하라고"): signed in as the official account (env CREFANS_OFFICIAL_ACCOUNT_ID), the service
 // page writes and deletes top-level comments on a visitor's AI trial post (author still guest:…) although its comments stay closed.
 // Such comments are official (official_by = the account id); replies and likes stay closed for everyone, the account included.
 // 2026-12-06: PG review-hours hiding (review-hours.ts).
 reviewHidden(p:any,viewer?:string){return reviewHoursHidden(p,viewer,officialAccountId(this.config));}
 private officialOnTrial(p:any,member?:string){const id=officialAccountId(this.config);return !!id&&member===id&&isGuestId(p.user_sub)&&!p.is_deleted;}
 private async commentsClosed(p:any){const c=await this.db.creator.findUnique({where:{user_id:p.user_sub}});return !p.allow_comments||(!!c&&!c.comments_enabled);}
 // Top-level lists keep deleted comments that still have visible replies, so the thread does not disappear.
 private commentWhere(postId:string,parentId?:string,officialOnly=false){if(officialOnly)return{posting_id:postId,parent_id:null,hidden:false,is_deleted:false,official_by:{not:null}};return parentId?{posting_id:postId,parent_id:parentId,is_deleted:false,hidden:false}:{posting_id:postId,parent_id:null,hidden:false,OR:[{is_deleted:false},{is_deleted:true,children:{some:{is_deleted:false,hidden:false}}}]};}
 async likeComment(member:string,postId:string,commentId:string,enabled:unknown){
  if(typeof enabled!=='boolean')reject(400,'INVALID_INPUT','좋아요 상태를 확인해주세요.');
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM comments WHERE id=${commentId} AND posting_id=${postId} FOR UPDATE`;
   const post=await tx.posting.findUnique({where:{id:postId}});
   if(!post||post.is_deleted||!await this.access(post,member,tx))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');
   const creator=await tx.creator.findUnique({where:{user_id:post.user_sub}});
   if(!post.allow_comments||(creator&&!creator.comments_enabled))reject(403,'COMMENTS_DISABLED','댓글이 닫혀 있습니다.');
   if(await tx.memberBlock.findFirst({where:{member_id:post.user_sub,target_id:member}}))reject(403,'COMMENT_BLOCKED','이 크리에이터의 댓글에 좋아요를 누를 수 없습니다.');
   const comment=await tx.comment.findFirst({where:{id:commentId,posting_id:postId,is_deleted:false,hidden:false}});
   if(!comment||comment.parent_id&&!await tx.comment.findFirst({where:{id:comment.parent_id,posting_id:postId,parent_id:null,hidden:false}}))reject(404,'COMMENT_NOT_FOUND','댓글을 찾을 수 없습니다.');
   await tx.commentLike.upsert({where:{comment_id_user_id:{comment_id:commentId,user_id:member}},create:{comment_id:commentId,user_id:member,is_deleted:!enabled,deleted_at:enabled?null:new Date()},update:{is_deleted:!enabled,deleted_at:enabled?null:new Date()}});
   return{liked:enabled,likes:await tx.commentLike.count({where:{comment_id:commentId,is_deleted:false}})};
  });
 }
 private async ownComment(member:string,postId:string,commentId:string){const p=await this.db.posting.findUnique({where:{id:postId}});if(!p||!await this.consumeContent(p,member))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');const c=await this.db.comment.findFirst({where:{id:commentId,posting_id:postId,is_deleted:false,hidden:false}});if(!c)reject(404,'COMMENT_NOT_FOUND','댓글을 찾을 수 없습니다.');if(c.author_id!==member)reject(403,'NOT_COMMENT_AUTHOR','내가 쓴 댓글만 수정하거나 삭제할 수 있습니다.');return c;}
 async editComment(member:string,postId:string,commentId:string,input:any){const c=await this.ownComment(member,postId,commentId);const body=text(input?.body,1000);if(body!==c.content)await this.db.comment.update({where:{id:c.id},data:{content:body,edited_at:new Date(),mentions:await this.resolveMentions(await this.db.posting.findUnique({where:{id:postId}}),member,body)}});return{message:'댓글을 수정했습니다.'};}
 async deleteComment(member:string,postId:string,commentId:string){const c=await this.ownComment(member,postId,commentId);await this.db.$transaction(async tx=>{const n=await tx.comment.updateMany({where:{id:c.id,is_deleted:false},data:{is_deleted:true,deleted_at:new Date()}});if(n.count)await tx.$executeRaw`UPDATE postings SET comment_count=comment_count-1 WHERE id=${postId}`/* 2026-11-22: keeps 최근 수정 */;});return{message:'댓글을 삭제했습니다.'};}
 async commentPage(id:string,viewer?:string,rawOffset?:string){const offset=Number(rawOffset||0);if(!Number.isSafeInteger(offset)||offset<0)reject(400,'INVALID_CURSOR','댓글 위치를 확인해주세요.');const comments=await this.comments(id,viewer,undefined,offset),post=await this.db.posting.findUnique({where:{id}}),total=await this.db.comment.count({where:this.commentWhere(id,undefined,await this.commentsClosed(post))});return{comments,nextOffset:comments.length&&offset+comments.length<total?offset+comments.length:null};}
 async addComment(member:string,postId:string,input:any){const p=await this.db.posting.findUnique({where:{id:postId}});if(!p||!await this.consumeContent(p,member))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');const official=this.officialOnTrial(p,member);if(official?input.parentId:await this.commentsClosed(p))reject(403,'COMMENTS_DISABLED','댓글이 닫혀 있습니다.');
   // A fan the post author blocked cannot add new comments or replies; what they wrote before stays.
   if(await this.db.memberBlock.findFirst({where:{member_id:p.user_sub,target_id:member}}))reject(403,'COMMENT_BLOCKED','이 크리에이터의 게시물에는 댓글을 달 수 없습니다.');
   const parent=input.parentId?await this.db.comment.findFirst({where:{id:input.parentId,posting_id:postId,parent_id:null,is_deleted:false,hidden:false}}):null;if(input.parentId&&!parent)reject(400,'INVALID_PARENT','답글 대상이 올바르지 않습니다.');
   const body=text(input.body),mentions=await this.resolveMentions(p,member,body);
   // Notify the post author of a comment, the parent's author of a reply, and everyone tagged; one notice per person.
   const notices=new Map<string,string>(mentions.map(m=>[m.id,'댓글에서 회원님을 언급했습니다.']));notices.set(parent?parent.author_id:p.user_sub,parent?'내 댓글에 답글이 달렸습니다.':'내 게시물에 새 댓글이 달렸습니다.');notices.delete(member);
   const recipients=await this.db.member.findMany({where:{id:{in:[...notices.keys()]},enabled:true},select:{id:true}}),blocked=await this.db.memberBlock.findMany({where:{OR:[{member_id:member},{target_id:member}]}});
   const to=recipients.map(r=>r.id).filter(id=>!blocked.some(b=>b.member_id===id||b.target_id===id));
   await this.db.$transaction(async tx=>{await tx.comment.create({data:{posting_id:postId,author_id:member,content:body,parent_id:parent?.id||null,mentions,...(official?{official_by:member}:{})}});await tx.$executeRaw`UPDATE postings SET comment_count=comment_count+1 WHERE id=${postId}`/* 2026-11-22: keeps 최근 수정 */;if(to.length)await tx.memberNotification.createMany({data:to.map(id=>({member_id:id,actor_id:member,type:'comment',text:notices.get(id)!,path:`/post/${postId}`}))});});return{message:'댓글을 등록했습니다.'};}
 // Who can be tagged: the post author and anyone with a visible comment on the post. Names are the ones comments show (the creator's page name too).
 private async mentionPeople(p:any){const authors=await this.db.comment.findMany({where:{posting_id:p.id,is_deleted:false,hidden:false},select:{author_id:true},distinct:['author_id']});const members=await this.db.member.findMany({where:{id:{in:[...new Set([p.user_sub,...authors.map(a=>a.author_id)])]},enabled:true},select:{id:true,nickname:true,picture:true}}),c=await this.db.creator.findUnique({where:{user_id:p.user_sub}});
   return members.map(m=>({id:m.id,image:m.picture||'',names:[...new Set([m.id===p.user_sub?c?.display_name:'',m.nickname].filter(Boolean) as string[])]}));}
 // "@이름" in the body tags that person; longer names are matched first and a name two participants share tags nobody. At most 10 per comment.
 private async resolveMentions(p:any,member:string,body:string){const owners=new Map<string,string[]>();for(const person of await this.mentionPeople(p))if(person.id!==member)for(const name of person.names)owners.set(name,[...(owners.get(name)||[]),person.id]);
   const found:{id:string;name:string}[]=[];let rest=body;for(const [name,ids] of [...owners].sort((a,b)=>b[0].length-a[0].length)){if(!rest.includes('@'+name))continue;rest=rest.split('@'+name).join(' ');if(ids.length===1&&!found.some(f=>f.id===ids[0]))found.push({id:ids[0],name});}return found.slice(0,10);}
 private async mentionView(stored:any){const list=(Array.isArray(stored)?stored:[]).filter((m:any)=>typeof m?.id==='string'&&typeof m?.name==='string');if(!list.length)return[];const live=await this.db.member.findMany({where:{id:{in:list.map((m:any)=>m.id)},enabled:true},select:{id:true}});return list.filter((m:any)=>live.some(l=>l.id===m.id)).map((m:any)=>({id:m.id,name:m.name}));}
 async mentionCandidates(member:string,postId:string){const p=await this.db.posting.findUnique({where:{id:postId}});if(!p||!await this.access(p,member))reject(403,'POST_ACCESS_DENIED','게시물 이용 권한이 없습니다.');const blocked=await this.db.memberBlock.findMany({where:{OR:[{member_id:member},{target_id:member}]}});
   return(await this.mentionPeople(p)).filter(x=>x.id!==member&&!blocked.some(b=>b.member_id===x.id||b.target_id===x.id)).map(x=>({name:x.names[0],image:x.image}));}
 async inbox(member:string){const rows=await this.db.directMessage.findMany({where:{OR:[{sender_id:member},{recipient_id:member}]},orderBy:{created_at:'desc'}});const grouped:Record<string,any[]>={};rows.reverse().forEach(m=>{const id=m.sender_id===member?m.recipient_id:m.sender_id;(grouped[id]??=[]).push({id:m.id,body:m.body,mine:m.sender_id===member,unread:m.recipient_id===member&&!m.read_at,...(m.sender_id===member?{read:!!m.read_at}:{}),time:m.created_at.toISOString()});/* read: my message was opened by the other side (2026-11-01). */});return grouped;}
 // 2026-11-24: who each conversation is with, fans included (the fan inbox used to list creators only). Public profile fields only
 // (no e-mail/phone); a closed or missing account reads '탈퇴한 사용자' as the 처리방침/약관 promise.
 async messageContacts(ids:string[]){const members=await this.db.member.findMany({where:{id:{in:ids},enabled:true}}),creators=await this.db.creator.findMany({where:{user_id:{in:members.map(m=>m.id)}}});
  const badges=await paidBadges(this.db,ids);
  return ids.map(id=>{const m=members.find(x=>x.id===id),c=creators.find(x=>x.user_id===id);return m?{id,name:c?.display_name||m.nickname,handle:c?.handle||m.preferred_username,image:c?.avatar||m.picture||'',isCreator:!!c,isPaidMember:!!m&&badges.get(m.id)===true,isFoundingMember:foundingBadgeVisible(m),isVerified:c?.is_verified===true,withdrawn:false}:{id,name:'탈퇴한 사용자',handle:'',image:'',isCreator:false,isFoundingMember:false,isVerified:false,withdrawn:true};});}
 async readMessages(member:string,target:string,ids:unknown){
   if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'||!id||id.length>191))reject(400,'INVALID_MESSAGE_IDS','읽을 메시지를 확인해주세요.');
   const rows=await this.db.directMessage.findMany({where:{recipient_id:member,sender_id:target,id:{in:ids as string[]}},select:{id:true}}),readIds=rows.map(row=>row.id);
   await this.db.directMessage.updateMany({where:{recipient_id:member,sender_id:target,id:{in:readIds},read_at:null},data:{read_at:new Date()}});
   return{message:'읽음 처리했습니다.',readIds};
 }
 async sendMessage(member:string,target:string,body:string){await this.member(target);if(member===target)reject(400,'INVALID_RECIPIENT','대상을 확인해주세요.');if(await this.db.memberBlock.findFirst({where:{OR:[{member_id:member,target_id:target},{member_id:target,target_id:member}]}}))reject(403,'BLOCKED','차단된 사용자와 대화할 수 없습니다.');await this.db.$transaction(async tx=>{await tx.directMessage.create({data:{sender_id:member,recipient_id:target,body:text(body)}});if((await tx.accountPreference.findUnique({where:{member_id:target}}))?.message_alert!==false)await tx.memberNotification.create({data:{member_id:target,actor_id:member,type:'message',text:'새 메시지가 도착했습니다.',path:'/messages'}});});return{message:'메시지를 보냈습니다.'};}
 async block(member:string,target:string,enabled:boolean){await this.member(target);if(enabled)await this.db.memberBlock.upsert({where:{member_id_target_id:{member_id:member,target_id:target}},create:{member_id:member,target_id:target},update:{}});else await this.db.memberBlock.deleteMany({where:{member_id:member,target_id:target}});return{message:'차단 설정을 저장했습니다.'};}
 // Reasons offered by the report dialog (front lib/crefans/report-reasons.ts). A request without one is filed as OTHER for older clients.
 async report(member:string,target:string,kind:'USER'|'POSTING'|'COMMENT',reason:unknown='OTHER'){if(!['INAPPROPRIATE','COPYRIGHT','SPAM','HARASSMENT','PRIVACY','OTHER'].includes(reason as string))reject(400,'INVALID_REPORT_REASON','신고 사유를 선택해주세요.');if(kind==='USER')await this.member(target);else if(kind==='COMMENT'?!await this.db.comment.findFirst({where:{id:target,is_deleted:false,hidden:false}}):!await this.db.posting.findUnique({where:{id:target}}))reject(404,'NOT_FOUND','신고 대상을 확인해주세요.');await this.db.userReport.create({data:{reporter_id:member,target_id:target,target_type:kind,reason:reason as any}});return{message:'신고를 접수했습니다.'};}
 async handleAvailability(member:string,value:unknown){const handle=profileHandle(value);return{handle,available:!await this.handleTaken(this.db,member,handle)};}
 private async handleTaken(db:Prisma.TransactionClient,member:string,handle:string){return handleTaken(db,member,handle);}
 async profile(member:string,input:any){
  // 2026-10-31: one public user name. members.preferred_username is the source; creators.handle (the creator profile address) follows it.
  const handle=input?.handle===undefined?undefined:profileHandle(input.handle);
  try{await this.db.$transaction(async tx=>{await lockHandlePolicy(tx);const priorMember=await tx.member.findUnique({where:{id:member}}),priorProfile=await tx.userProfile.findUnique({where:{user_id:member}});
   if(handle!==undefined&&handle!==priorMember?.preferred_username){if(await this.handleTaken(tx,member,handle))reject(409,'HANDLE_TAKEN','이미 사용 중인 핸들입니다.');await tx.creator.updateMany({where:{user_id:member},data:{handle}});
    // The old handle stays this member's and keeps leading to the profile (watermarks print it, 2026-11-02); taking it back frees the reservation.
    if(priorMember?.preferred_username)await tx.retiredHandle.upsert({where:{handle:priorMember.preferred_username},create:{handle:priorMember.preferred_username,member_id:member},update:{}});await tx.retiredHandle.deleteMany({where:{handle,member_id:member}});}
   await tx.member.update({where:{id:member},data:{nickname:text(input.name,40),...(handle!==undefined?{preferred_username:handle}:{})}});await tx.userProfile.upsert({where:{user_id:member},create:{user_id:member,bio:text(input.bio,120,false)},update:{bio:text(input.bio,120,false)}});await enqueueOperation(tx,'member.profile.updated',{memberId:member},undefined,auditChange({nickname:priorMember?.nickname,bio:priorProfile?.bio,handle:priorMember?.preferred_username},{nickname:input.name,bio:input.bio,handle:handle??priorMember?.preferred_username}));});}catch(error){if(handle!==undefined&&error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'&&await this.handleTaken(this.db,member,handle))reject(409,'HANDLE_TAKEN','이미 사용 중인 핸들입니다. 다시 중복 확인해주세요.');throw error;}return{message:'프로필을 저장했습니다.'};}
 async settings(member:string,input:any,currentAccess?:string){const keys={notifications:{contentAlert:'content_alert',messageAlert:'message_alert',marketingAlert:'marketing_alert'},privacy:{showActivity:'show_activity',allowSearch:'allow_search',showFollowers:'show_followers',showFollowing:'show_following'}};
   if(input.section==='password'){const m=await this.member(member);if(typeof input.currentPassword!=='string'||input.currentPassword.length>256||!await matchesPassword(input.currentPassword,m.password_hash))reject(403,'INVALID_PASSWORD','현재 비밀번호를 확인해주세요.');const password=assertNewPassword(input.newPassword);if(await matchesPassword(password,m.password_hash))reject(400,'PASSWORD_UNCHANGED','현재 비밀번호와 다른 비밀번호를 입력해주세요.');const hash=await hashPassword(password);
    // 2026-11-16 user decision: the device that changed the password stays signed in, every other session ends, and the member
    // gets an in-app notice plus mail (an unexpected change is the main sign of a taken-over account).
    await this.db.$transaction(async tx=>{await tx.member.update({where:{id:member},data:{password_hash:hash}});await tx.memberSession.deleteMany({where:{member_id:member,...(currentAccess?{NOT:{access_hash:digest(currentAccess)}}:{})}});
     await appendAudit(tx,{category:'security',action:'member.password_changed',entityId:member});
     await notifyMember(tx,{dedupeKey:`password-changed:${randomUUID()}`,memberId:member,kind:'password-changed',path:'/settings',text:'계정 비밀번호가 변경됐어요. 본인이 바꾸지 않았다면 바로 비밀번호 찾기로 다시 바꾸고 고객센터에 알려 주세요.',rows:[['내용','비밀번호 변경'],['적용','다른 기기는 로그아웃']],note:'본인이 바꾸지 않았다면 로그인 화면의 비밀번호 찾기로 바로 다시 바꿔 주세요.'});});
    return{message:'비밀번호를 변경했어요. 다른 기기에서는 다시 로그인해야 해요.'};}
   else if(input.section==='email')reject(409,'EMAIL_VERIFICATION_REQUIRED','새 이메일 인증 후 변경할 수 있습니다.');
   else if(input.section==='account')return this.profile(member,{name:input.name,bio:(await this.db.userProfile.findUnique({where:{user_id:member}}))?.bio||''});
   else{const mapping=keys[input.section];if(!mapping)reject(400,'INVALID_SECTION','설정 항목을 확인해주세요.');const data:any={};for(const [key,field]of Object.entries(mapping)){if(key==='showFollowers'&&input[key]===undefined)continue;if(typeof input[key]!=='boolean')reject(400,'INVALID_INPUT','설정값을 확인해주세요.');data[field as string]=input[key];}let reward:{beans:number;expiresAt:string}|null=null;await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;if(input.section==='notifications'){const before=await tx.accountPreference.findUnique({where:{member_id:member}});if(input.marketingAlert&&(!before?.marketing_alert||!before.marketing_consent_id)){const agreement=this.legal.requirePublished();if(input.marketingVersion!==agreement.versions.marketing)reject(409,'POLICY_VERSION_CHANGED','광고 메일 선택 동의 내용을 다시 확인해주세요.');}reward=(await recordMarketingChoice(tx,member,input.marketingAlert,'settings',this.legal.signup().documents.marketing,new Date(),marketingRewardOn(this.config))).reward;delete data.marketing_alert;}await tx.accountPreference.upsert({where:{member_id:member},create:{member_id:member,...data},update:data});});
    // 2026-11-18: the first advertising consent's promotion beans are reported only when they were actually credited.
    if(reward)return{message:`설정을 저장했어요. 프로모션콩 ${reward.beans}개를 넣어드렸어요.`,marketingReward:reward};}return{message:'설정을 저장했습니다.'};}
 async inquiry(member:string,input:any){await this.db.supportTicket.create({data:{member_id:member,category:text(input.category,50),title:text(input.title,80),message:text(input.message,2000)}});return{message:'문의를 접수했습니다.'};}
 // D8 (2026-10-30): a creator leaves only after sales stop, every paid subscription period has ended and no receivable is open.
 // Earnings left over are withdrawn first (below the minimum is allowed for this); nothing may still be on hold.
 async closingBlockers(tx:any,member:string){const blockers:{code:string;message:string}[]=[];if(!await tx.creator.findUnique({where:{user_id:member}}))return blockers;
  if(await tx.membershipItem.count({where:{creator_id:member,is_active:true,is_deleted:false}}))blockers.push({code:'MEMBERSHIP_ON_SALE',message:'판매 중인 멤버십이 있습니다. 먼저 판매를 중단해주세요.'});
  const last=await tx.subscription.findFirst({where:{membership_item:{creator_id:member},status:{in:['ONGOING','CANCELLED']},ended_at:{gt:new Date()}},orderBy:{ended_at:'desc'}});if(last)blockers.push({code:'PAID_PERIOD_REMAINS',message:`이미 결제된 구독 기간이 ${dateOnly(last.ended_at)}에 끝난 뒤 탈퇴할 수 있습니다.`});
  if(await tx.creatorReceivable.count({where:{creator_id:member,status:'open'}}))blockers.push({code:'RECEIVABLE_OPEN',message:'미수금 정산이 끝난 뒤 탈퇴할 수 있습니다.'});
  return blockers;}
 async assertClosingReady(tx:any,member:string){const [first]=await this.closingBlockers(tx,member);if(first)reject(409,first.code,first.message);}
 async withdrawAccount(member:string){
  await this.db.$transaction(tx=>this.closeAccount(tx,member),{isolationLevel:'ReadCommitted'});return{message:'회원 탈퇴가 완료되었습니다.'};
 }
 // Shared by self-withdrawal and the console erase: refuse while money or a paid period is left, then deactivate.
 async closeAccount(tx:any,member:string){
   // Use the bean mutation lock before deactivation, so a concurrent credit cannot be lost.
   if(this.config.get('BEAN_LEDGER_ENABLED')==='true'){
    await tx.$queryRaw`SELECT id FROM bean_wallets WHERE id=${'bean-company'} FOR UPDATE`;
    const wallet=await tx.beanWallet.findUnique({where:{owner_key:`member:${member}`}});
    // Purchased beans are refunded from the wallet first and received beans withdrawn; promotion beans simply lapse with the account.
    const left=wallet?await tx.beanAccount.findMany({where:{wallet_id:wallet.id,balance:{gt:0}}}):[];
    if(left.some((a:any)=>a.bucket==='purchased'))reject(409,'BEAN_BALANCE_REMAINS','남은 충전 콩은 지갑의 충전 내역에서 환불을 신청한 뒤 탈퇴해주세요. 프로모션콩은 탈퇴하면 사라집니다.');
    if(left.some((a:any)=>a.bucket!=='promotion'))reject(409,'BEAN_BALANCE_REMAINS','후원받은 콩을 먼저 출금해주세요. 탈퇴 전에는 최소 출금 수량보다 적어도 전부 출금할 수 있습니다.');
    if(await tx.beanCharge.count({where:{member_id:member,status:{in:['pending','processing']}}})||await tx.beanPayout.count({where:{creator_id:member,status:{in:['requested','processing','blocked']}}}))reject(409,'PENDING_BEAN_OPERATION','진행 중인 콩 충전·출금을 먼저 확인해주세요.');
   }
   if(await tx.subscription.count({where:{subscriber_id:member,status:'ONGOING',auto_renew:true}}))reject(409,'ACTIVE_SUBSCRIPTION','자동 갱신 구독을 먼저 해지해주세요.');
   if(await tx.withdrawalRequest.count({where:{creator_id:member,status:{in:['requested','processing']}}}))reject(409,'PENDING_WITHDRAWAL','처리 중인 출금이 있습니다.');
   if(await tx.creator.findUnique({where:{user_id:member}})){await this.assertClosingReady(tx,member);const entries=await tx.revenueEntry.findMany({where:{creator_id:member}}),paid=await tx.withdrawalRequest.aggregate({where:{creator_id:member,status:'paid'},_sum:{amount:true}});if(entries.reduce((n:any,e:any)=>n+e.net,0)-(paid._sum.amount||0)>0)reject(409,'EARNINGS_REMAIN','남은 멤버십 수익을 먼저 출금해주세요. 탈퇴 전에는 최소 출금액보다 적어도 전액 출금할 수 있습니다.');}
   // Personal data is purged 30 days later (member-purge job, AUTO_PURGE_WITHDRAWN); card billing keys are released now since nothing will renew.
   await tx.member.update({where:{id:member},data:{enabled:false,withdrawn_at:new Date()}});
   // 2026-11-24 user decision: the same email / phone / CI may sign up again as a new account (member-rejoin.ts).
   await releaseWithdrawnIdentifiers(tx,member);await tx.creator.updateMany({where:{user_id:member},data:{is_active:false}});await tx.memberSession.deleteMany({where:{member_id:member}});await tx.billingMethod.updateMany({where:{member_id:member,deleted_at:null},data:{deleted_at:new Date(),is_default:false}});
 }
 async common(member?:string){const docs=await this.db.serviceDocument.findMany({where:{kind:'notice',OR:[{published:true},{banner_visible:true}]},orderBy:[{updated_at:'desc'},{id:'desc'}]});
   const noticeView=(d:typeof docs[number])=>({id:d.id,title:d.title,category:d.category,date:dateOnly(d.updated_at),pinned:d.pinned,paragraphs:(d.content as any).paragraphs||[]});
   const banner=docs.find(d=>d.banner_visible);
   const creator = member && await this.db.creator.findFirst({where:{user_id:member,is_active:true},select:{id:true}});
   const privateDocs = creator ? await this.db.serviceDocument.findMany({where:{kind:'creator_notice'},orderBy:[{updated_at:'desc'},{id:'desc'}]}) : [];
   const home = privateDocs.find(d=>d.banner_visible);
   const studio = privateDocs.find(d=>(d.content as any)?.studioBanner===true);
   const catalog=this.legal.catalog(),legal:Record<string,any>={...catalog.documents};if(catalog.upcoming){legal['terms-next']=catalog.upcoming.documents.terms;legal['policy-next']=catalog.upcoming.documents.policy;}return{creatorNotices:privateDocs.filter(d=>d.published).map(noticeView),creatorHomeBanner:home?noticeView(home):null,creatorStudioBanner:studio?noticeView(studio):null,notices:docs.filter(d=>d.published).map(noticeView),bannerNotice:banner?noticeView(banner):null,legal,auth:{email:'',guidance:''},paymentMethods:member?(await this.db.billingMethod.findMany({where:{member_id:member,deleted_at:null}})).map(billingMethodView):[],paymentGuidance:'카드 정보는 결제사 등록창에서 입력합니다. 등록만으로 결제되지 않으며, 가입한 멤버십의 정기결제에 사용됩니다.'};}
 async publicProfile(id:string,viewer?:string){if(isGuestId(id))return guestProfile(id) as any;const creatorHandle=await this.db.creator.findUnique({where:{handle:id}});let member=await this.db.member.findFirst({where:{enabled:true,OR:[{id:creatorHandle?.user_id||id},{preferred_username:id}]}});
  // A retired handle (profile changed it) resolves to the member's current profile; the response carries the current handle.
  if(!member){const retired=await this.db.retiredHandle.findUnique({where:{handle:id}});if(retired?.member_id)member=await this.db.member.findFirst({where:{id:retired.member_id,enabled:true}});}if(!member)reject(404,'MEMBER_NOT_FOUND','프로필을 찾을 수 없습니다.');const c=await this.db.creator.findUnique({where:{user_id:member.id},include:{category:true}}),pref=await this.db.accountPreference.findUnique({where:{member_id:member.id}}),p=await this.db.userProfile.findUnique({where:{user_id:member.id}});const own=viewer===member.id;return{id:member.id,name:c?.display_name||member.nickname,handle:c?.handle||member.preferred_username,image:c?.avatar||member.picture||'',cover:c?.cover||p?.cover||'',position:'center',bio:p?.bio||'',about:c?.about||p?.bio||'',links:c?.links||{},tags:c?.category?[c.category.name]:[],plans:c?(await this.db.membershipItem.findMany({where:{creator_id:member.id,is_deleted:false}})).map(p=>this.plan(p)):[],isCreator:!!c,searchable:!!c?.is_active&&pref?.allow_search!==false,postCount:await this.db.posting.count({where:{user_sub:member.id,status:'PUBLISHED',is_deleted:false,is_public:true}}),followersPublic:pref?.show_followers!==false,followingPublic:pref?.show_following!==false,followers:own||pref?.show_followers!==false?String(await this.db.userFollow.count({where:{following_id:member.id,deleted_at:null}})):'',followerCount:own||pref?.show_followers!==false?await this.db.userFollow.count({where:{following_id:member.id,deleted_at:null}}):undefined,followingCount:own||pref?.show_following!==false?await this.db.userFollow.count({where:{follower_id:member.id,deleted_at:null}}):undefined,promoted:promotionActive(c),isPaidMember:(await paidBadges(this.db,[member.id])).get(member.id)===true,isFoundingMember:foundingBadgeVisible(member),isVerified:c?.is_verified===true};}
 async directory(viewer?:string,query='',category='',cursor?:string){
  query=text(query,100,false);category=text(category,60,false);
  const hidden=await this.db.accountPreference.findMany({where:{allow_search:false},select:{member_id:true}});
  const disabled=await this.db.$queryRaw<Array<{user_id:string}>>`SELECT c.user_id FROM creators c INNER JOIN members m ON m.id=c.user_id WHERE m.enabled=0`;
  const members=query?await this.db.member.findMany({where:{enabled:true,OR:[{nickname:{contains:query}},{preferred_username:{contains:query}}]},select:{id:true}}):[];
  const biographies=query?await this.db.userProfile.findMany({where:{bio:{contains:query}},select:{user_id:true}}):[];
  const where={is_active:true,user_id:{notIn:[...hidden.map(m=>m.member_id),...disabled.map(m=>m.user_id)]},...(category&&category!=='전체'?{category:{name:category}}:{}),...(query?{OR:[{display_name:{contains:query}},{handle:{contains:query}},{category:{name:{contains:query}}},{user_id:{in:[...members.map(m=>m.id),...biographies.map(p=>p.user_id)]}}]}:{})};
  const [rows,newest]=await Promise.all([
   this.db.creator.findMany({where,orderBy:[{promoted:'desc'},{ad_promoted_until:'desc'},{id:'asc'}],...(cursor?{cursor:{id:cursor},skip:1}:{}),take:21}),
   cursor?Promise.resolve([]):this.db.creator.findMany({where,orderBy:[{created_at:'desc'},{id:'desc'}],take:6})
  ]);
  const more=rows.length>20;if(more)rows.pop();
  const profiles=new Map<string,any>();
  for(const row of [...rows,...newest])if(!profiles.has(row.user_id)&&await this.db.member.findFirst({where:{id:row.user_id,enabled:true}}))profiles.set(row.user_id,await this.publicProfile(row.user_id,viewer));
  return{creators:rows.flatMap(row=>profiles.has(row.user_id)?[profiles.get(row.user_id)]:[]),newCreators:newest.flatMap(row=>profiles.has(row.user_id)?[profiles.get(row.user_id)]:[]),nextCursor:more?rows[rows.length-1].id:null};
 }
 async postPage(viewer:string|undefined,creatorId?:string,cursor?:string,category=''){category=text(category,60,false);const filtered=!creatorId&&!!category&&category!=='전체';const active=await this.db.creator.findMany({where:{is_active:true},select:{user_id:true}});let resolved=creatorId?await this.postAuthor(creatorId):undefined;const creatorAuthor=resolved?await this.db.creator.findUnique({where:{user_id:resolved},select:{user_id:true}}):null;if(resolved&&creatorAuthor&&!active.some(c=>c.user_id===resolved)&&viewer!==resolved)reject(404,'CREATOR_UNAVAILABLE','공개되지 않은 프로필입니다.');
   // 2026-11-15: the feed also carries posts by members who are not creators; inactive creators and disabled members stay out.
   // 2026-11-24 user decision: a category filter uses the post's own category (postings.category_id), not the author's creator category.
   const authorFilter=resolved?resolved:{notIn:await this.hiddenAuthors()};
   const sensitiveRoom=filtered&&category==='NSFW관';
   if(sensitiveRoom&&!await this.db.creatorCategory.findFirst({where:{id:sensitiveFeedId,is_active:true,is_deleted:false},select:{id:true}}))return{posts:[],creators:[],nextCursor:null};
   const galleryFilter:import('@prisma/client').Prisma.PostingWhereInput=sensitiveRoom?{
    medias:{some:{is_deleted:false,media:{is_deleted:false,type:'IMAGE',processing_status:'COMPLETED',metadata:{path:'$.sensitivePhoto',equals:true}}}},
    ...(!viewer?{is_membership:false,access_plan_id:null,is_sensitive:false}:{})
   }:filtered?{category:{name:category}}:{};
   const rows=await this.db.posting.findMany({where:{user_sub:authorFilter,...galleryFilter,...(!creatorId&&!sensitiveRoom?await generalFeedFilter(this.db):{}),status:'PUBLISHED',is_deleted:false,hidden_at:null,is_public:true,OR:[{publish_start_at:null},{publish_start_at:{lte:new Date()}}],AND:[{OR:[{publish_end_at:null},{publish_end_at:{gt:new Date()}}]},{OR:[{NOT:{user_sub:{startsWith:GUEST_PREFIX}}},{guest_ongoing_public:true},{published_at:{gt:guestCutoff()}}]}]},...(cursor?{cursor:{id:cursor},skip:1}:{}),include:{category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}},orderBy:[{published_at:'desc'},{id:'desc'}],take:21});const more=rows.length>20;if(more)rows.pop();const cursorId=more?rows[rows.length-1].id:null;const shown=rows.filter(p=>!this.reviewHidden(p,viewer));const authors=await Promise.all([...new Set(shown.map(p=>p.user_sub))].map(id=>this.publicProfile(id,viewer)));const open=resolved&&!viewer?await profileOpenPost(this.db,resolved):null;return{posts:await Promise.all(shown.map(p=>this.post(p,viewer,true,p.id===open))),creators:authors,nextCursor:cursorId};}
 // Post search (2026-11-08 user decision): same visibility as the feed plus the creator search opt-out; the body is
 // searched only for posts anyone may read (not membership, not plan-only, not sensitive), so paid text never matches.
 async postSearch(viewer:string|undefined,query:unknown,cursor?:string){
  const q=text(query??'',100,false).trim();if(!q)return{posts:[],creators:[],nextCursor:null};
  const [active,hidden,disabled]=await Promise.all([this.db.creator.findMany({where:{is_active:true},select:{user_id:true}}),this.db.accountPreference.findMany({where:{allow_search:false},select:{member_id:true}}),this.db.$queryRaw<Array<{user_id:string}>>`SELECT c.user_id FROM creators c INNER JOIN members m ON m.id=c.user_id WHERE m.enabled=0`]);
  const excluded=new Set([...hidden.map(h=>h.member_id),...disabled.map(d=>d.user_id)]),ids=active.map(c=>c.user_id).filter(id=>!excluded.has(id));
  // 2026-11-15: posts by members who are not creators are searchable too, unless the member opted out of search or is disabled.
  const members=await this.db.posting.findMany({where:{NOT:{user_sub:{startsWith:GUEST_PREFIX}},user_sub:{notIn:[...active.map(c=>c.user_id),...await this.hiddenAuthors(),...hidden.map(h=>h.member_id)]},status:'PUBLISHED',is_deleted:false},distinct:['user_sub'],select:{user_sub:true}});for(const row of members)if(!await this.db.creator.findUnique({where:{user_id:row.user_sub},select:{user_id:true}}))ids.push(row.user_sub);
  const now=new Date(),rows=await this.db.posting.findMany({where:{user_sub:{in:ids},status:'PUBLISHED',is_deleted:false,hidden_at:null,is_public:true,OR:[{publish_start_at:null},{publish_start_at:{lte:now}}],
   AND:[{OR:[{publish_end_at:null},{publish_end_at:{gt:now}}]},{OR:[{title:{contains:q}},{is_membership:false,access_plan_id:null,is_sensitive:false,content:{contains:q}}]}]},
   ...(cursor?{cursor:{id:cursor},skip:1}:{}),include:{category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}},orderBy:[{published_at:'desc'},{id:'desc'}],take:21});
  const more=rows.length>20;if(more)rows.pop();const cursorId=more?rows[rows.length-1].id:null;
  rows.splice(0,rows.length,...rows.filter(p=>!this.reviewHidden(p,viewer)));
  const authors=await Promise.all([...new Set(rows.map(p=>p.user_sub))].map(id=>this.publicProfile(id,viewer)));
  // 2026-11-09 user decision "검색은 제외, 피드·상세는 열람": results are previews (expose=false), so membership posts stay
  // locked even for subscribers and consumeContent never records content_accessed_at; opening the detail does.
  return{posts:await Promise.all(rows.map(p=>this.post(p,viewer,false))),creators:authors,nextCursor:cursorId};
 }
 // An unpublished post (is_public=false, 2026-11-07) answers 404 to everyone but its author, like a missing one.
  async postDetail(id:string,viewer?:string){const p=await this.db.posting.findFirst({where:{id,is_deleted:false,hidden_at:null,status:'PUBLISHED',OR:[{is_public:true},...(viewer?[{user_sub:viewer}]:[])]},include:{category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}}});if(!p||this.reviewHidden(p,viewer)||isGuestId(p.user_sub)&&!await this.access(p,viewer))reject(404,'POST_NOT_FOUND','게시물을 찾을 수 없습니다.');return{post:await this.post(p,viewer),creator:await this.publicProfile(p.user_sub,viewer)};}
 async notifyPost(post:any,tx:any=this.db){return notifyPost(tx,post);}
 async profileConnections(id:string,kind:string,offsetText:string,viewer?:string){
  if(!['followers','following'].includes(kind)||!/^\d+$/.test(offsetText)||!Number.isSafeInteger(Number(offsetText)))reject(400,'INVALID_CONNECTIONS_QUERY','목록 조회 조건이 올바르지 않습니다.');
  const profile=await this.publicProfile(id,viewer),pref=await this.db.accountPreference.findUnique({where:{member_id:profile.id}});
  if(viewer!==profile.id&&(kind==='followers'?pref?.show_followers===false:pref?.show_following===false))reject(403,'CONNECTIONS_PRIVATE','비공개 목록입니다.');
  const offset=Number(offsetText),rows=await this.db.userFollow.findMany({where:{...(kind==='followers'?{following_id:profile.id}:{follower_id:profile.id}),deleted_at:null},orderBy:[{followed_at:'desc'},{id:'asc'}],skip:offset,take:21}),more=rows.length>20;
  if(more)rows.pop();const people=[];
  for(const row of rows){const memberId=kind==='followers'?row.follower_id:row.following_id;if(await this.db.member.findFirst({where:{id:memberId,enabled:true}}))people.push(await this.publicProfile(memberId,viewer));}
  return{profile,people,nextOffset:more?offset+20:null};
 }
 async profileFollowing(id:string,viewer?:string){const member=await this.member(id),pref=await this.db.accountPreference.findUnique({where:{member_id:member.id}});if(viewer!==member.id&&pref?.show_following===false)reject(403,'FOLLOWING_PRIVATE','팔로잉은 비공개입니다.');const rows=await this.db.userFollow.findMany({where:{follower_id:member.id,deleted_at:null},take:100});return Promise.all(rows.map(r=>this.publicProfile(r.following_id,viewer)));}

}
