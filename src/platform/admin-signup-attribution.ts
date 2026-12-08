// 2026-12-08 user request (크리에이터 가입 유도 집계): members who signed up after pressing "회원가입하고 보기" on a member post,
// counted per post author so the console can see which creators brought members in (basis for a later reward; the reward rule is
// not decided). A withdrawn member whose entry row was purged is no longer counted.
export async function signupAttribution(db:any){
 const rows:{member_id:string;signup_post_id:string;created_at:Date}[]=await db.memberEntrySource.findMany({where:{signup_post_id:{not:''}},select:{member_id:true,signup_post_id:true,created_at:true}});
 const posts:{id:string;title:string;user_sub:string}[]=rows.length?await db.posting.findMany({where:{id:{in:[...new Set(rows.map(r=>r.signup_post_id))]}},select:{id:true,title:true,user_sub:true}}):[];
 const authors=[...new Set(posts.map(p=>p.user_sub))];
 const creators:{user_id:string;display_name:string}[]=authors.length?await db.creator.findMany({where:{user_id:{in:authors}},select:{user_id:true,display_name:true}}):[];
 const byAuthor=new Map<string,{authorId:string;name:string;signups:number;lastSignupAt:Date;posts:Map<string,{id:string;title:string;signups:number}>}>();
 for(const row of rows){
  const post=posts.find(p=>p.id===row.signup_post_id);if(!post)continue;
  let a=byAuthor.get(post.user_sub);
  if(!a)byAuthor.set(post.user_sub,a={authorId:post.user_sub,name:creators.find(c=>c.user_id===post.user_sub)?.display_name||'',signups:0,lastSignupAt:row.created_at,posts:new Map()});
  a.signups++;if(row.created_at>a.lastSignupAt)a.lastSignupAt=row.created_at;
  const p=a.posts.get(post.id)??{id:post.id,title:post.title,signups:0};p.signups++;a.posts.set(post.id,p);
 }
 const items=[...byAuthor.values()].map(a=>({...a,lastSignupAt:a.lastSignupAt.toISOString(),posts:[...a.posts.values()].sort((x,y)=>y.signups-x.signups)})).sort((x,y)=>y.signups-x.signups||y.lastSignupAt.localeCompare(x.lastSignupAt));
 return{items,total:items.reduce((n,a)=>n+a.signups,0)};
}
