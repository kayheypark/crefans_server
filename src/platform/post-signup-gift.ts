import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {beanPolicy} from './bean-policy';
import {ensureBeanWallet,postBeanMovement} from './bean-ledger';
import {refreshMemberBalance} from './member-balance-summary';
import {reviewHoursHidden} from './review-hours';
import {signupGated} from './signup-gate';

export function postGiftProof(secret:string|undefined,post:string,author:string){
 if(!secret)return undefined;
 return createHmac('sha256',secret).update('post-signup-gift:v1:'+post+':'+author).digest('hex');
}

// Runs in the signup transaction. The company funds both gifts and the author's notice reveals no signup identity.
export async function grantPostSignupGift(tx:Prisma.TransactionClient,member:string,source:any,secret:string|undefined,official:string|null){
 const id=source?.signupPostId,proof=source?.postGiftProof;
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id)||typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return;
 const now=new Date();
 const post=await tx.posting.findFirst({where:{id,status:'PUBLISHED',is_public:true,is_deleted:false,is_membership:false,hidden_at:null,is_sensitive:false,guest_visible:false,
  AND:[{OR:[{publish_start_at:null},{publish_start_at:{lte:now}}]},{OR:[{publish_end_at:null},{publish_end_at:{gt:now}}]}],
  medias:{some:{is_deleted:false,media:{is_deleted:false,processing_status:{in:['COMPLETED','PROCESSING']}}}}},select:{user_sub:true,review_hours_hidden:true}});
 if(!post||post.user_sub===member||!signupGated(post.user_sub,null,official)||reviewHoursHidden(post,undefined,official))return;
 const expected=postGiftProof(secret,id,post.user_sub);
 if(!expected||!timingSafeEqual(Buffer.from(proof),Buffer.from(expected)))return;
 if(!await tx.member.findFirst({where:{id:post.user_sub,withdrawn_at:null,enabled:true},select:{id:true}}))return;
 const creator=await tx.creator.findUnique({where:{user_id:post.user_sub},select:{is_active:true}});
 if(creator&&!creator.is_active)return;
 await tx.$queryRaw`SELECT id FROM bean_wallets WHERE id=${'bean-company'} FOR UPDATE`;
 const key='post-signup:'+member;
 if(await tx.beanPromotion.findUnique({where:{request_key:key+':reader'}}))return;
 const stock=await tx.beanAccount.findUniqueOrThrow({where:{wallet_id_bucket:{wallet_id:'bean-company',bucket:'stock'}}});
 const expires=new Date(now);expires.setFullYear(expires.getFullYear()+beanPolicy.validityYears);
 for(const [role,recipient] of [['reader',member],['author',post.user_sub]]){
  const wallet=await ensureBeanWallet(tx,recipient);
  const dest=await tx.beanAccount.findUniqueOrThrow({where:{wallet_id_bucket:{wallet_id:wallet.id,bucket:'promotion'}}});
  const reason=role==='author'?'내 게시글을 통한 신규 가입':'회원 게시글을 통한 신규 가입';
  const grant=await tx.beanPromotion.create({data:{request_key:key+':'+role,member_id:recipient,quantity:1,reason,actor_id:'system:post-signup'}});
  await postBeanMovement({$transaction:(fn:any)=>fn(tx),beanMovement:tx.beanMovement},{requestKey:'promotion:'+grant.id,kind:'promotion',reason,actorId:grant.actor_id,referenceId:grant.id,
   entries:[{accountId:stock.id,delta:-1},{accountId:dest.id,delta:1}]});
  await tx.beanLot.create({data:{member_id:recipient,bucket:'promotion',grant_id:grant.id,available:1,release_at:now,expires_at:expires}});
  await refreshMemberBalance(tx,recipient,['beans']);
  await tx.memberNotification.create({data:{member_id:recipient,type:'bean-promotion',path:role==='author'?'/post/'+id:'/beans',
   text:role==='author'?'내 글을 보고 1명이 가입했어요. 프로모션콩 1개를 받았어요.':'가입 선물로 프로모션콩 1개를 받았어요. 게시글 작성자에게도 1개가 전달됐어요.'}});
 }
}

export async function postGiftThumbnails(db:Prisma.TransactionClient,viewer:string|undefined,notifications:{type:string;path:string}[]){
 const ids=notifications.filter(n=>n.type==='bean-promotion'&&n.path.startsWith('/post/')).map(n=>n.path.slice(6));
 const thumbnails=new Map<string,string>();
 if(!viewer||!ids.length)return thumbnails;
 const posts=await db.posting.findMany({where:{id:{in:ids},user_sub:viewer,is_deleted:false},select:{id:true,medias:{where:{is_deleted:false,media:{is_deleted:false,processing_status:'COMPLETED'}},orderBy:{sort_order:'asc'},take:1,select:{media:{select:{id:true,type:true}}}}}});
 for(const post of posts){
  const media=post.medias[0]?.media;
  if(media)thumbnails.set('/post/'+post.id,`/api/v1/media/${media.id}/${media.type==='VIDEO'?'thumbnail':'file'}`);
 }
 return thumbnails;
}
