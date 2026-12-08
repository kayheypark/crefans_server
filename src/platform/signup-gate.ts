import {isGuestId} from './guest-policy';

// 2026-12-08 user decision (회원 게시물 가입 유도): for a signed-out visitor, photos and videos of posts written by members are shown
// only as a blurred preview with "'<name>'님의 게시글 / 회원가입하고 보기". Guest-trial posts and the official account are not gated.
export const signupGated=(author:string,viewer:string|undefined|null,official:string|null)=>!viewer&&!!author&&!isGuestId(author)&&author!==official;
/** Blur of the 360px preview; matches the approved 20px CSS blur at a 375px-wide phone card (20 × 360 / 375 ≈ 19). */
export const SIGNUP_PREVIEW_BLUR=19,SIGNUP_PREVIEW_BRIGHTNESS=0.6;

/** 2026-12-08 user decision ("프로필에서는 비회원은 하나만"): on a creator's profile a signed-out visitor sees the newest public post
 * that has a photo or video in full (a creator with one such post shows it in full); the rest stay blurred. The feed and the post
 * page keep the blur. The same post's original file is served too (media.controller), since the profile shows it. */
export async function profileOpenPost(db:any,author:string):Promise<string|null>{
 const now=new Date();
 const p=await db.posting.findFirst({where:{user_sub:author,status:'PUBLISHED',is_deleted:false,hidden_at:null,is_public:true,is_membership:false,access_plan_id:null,is_sensitive:false,review_hours_hidden:false,
  OR:[{publish_start_at:null},{publish_start_at:{lte:now}}],AND:[{OR:[{publish_end_at:null},{publish_end_at:{gt:now}}]}],
  medias:{some:{is_deleted:false,media:{is_deleted:false,processing_status:'COMPLETED'}}}},orderBy:[{published_at:'desc'},{id:'desc'}],select:{id:true}});
 return p?.id??null;
}
