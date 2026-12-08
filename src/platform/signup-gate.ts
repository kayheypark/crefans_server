import {isGuestId} from './guest-policy';

// 2026-12-08 user decision (회원 게시물 가입 유도): for a signed-out visitor, photos and videos of posts written by members are shown
// only as a blurred preview with "'<name>'님의 게시글 / 회원가입하고 보기". Guest-trial posts and the official account are not gated.
export const signupGated=(author:string,viewer:string|undefined|null,official:string|null)=>!viewer&&!!author&&!isGuestId(author)&&author!==official;
/** Blur of the 360px preview; matches the approved 20px CSS blur at a 375px-wide phone card (20 × 360 / 375 ≈ 19). */
export const SIGNUP_PREVIEW_BLUR=19,SIGNUP_PREVIEW_BRIGHTNESS=0.6;
