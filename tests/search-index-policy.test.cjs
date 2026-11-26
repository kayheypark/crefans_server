// 2026-11-26: which posts the server marks searchIndexable (pure policy, no DB).
const test=require("node:test"),assert=require("node:assert/strict");
const {postSearchIndexable}=require("../dist/src/platform/search-index-policy");
const post={status:"PUBLISHED",is_deleted:false,is_public:true,is_membership:false,is_sensitive:false};
const member={guest:false,allowSearch:true,creatorActive:null};
test("public posts by members, active creators and AI-trial guests are indexable",()=>{
 assert.equal(postSearchIndexable(post,member,[]),true);
 assert.equal(postSearchIndexable(post,{...member,creatorActive:true},[]),true);
 assert.equal(postSearchIndexable(post,{guest:true,allowSearch:false,creatorActive:null},[]),true);
});
test("search opt-out, inactive creators, locked, hidden, sensitive or unpublished posts are not",()=>{
 assert.equal(postSearchIndexable(post,{...member,allowSearch:false},[]),false);
 assert.equal(postSearchIndexable(post,{...member,creatorActive:false},[]),false);
 for(const change of [{is_membership:true},{is_public:false},{is_sensitive:true},{is_deleted:true},{status:"DRAFT"}])assert.equal(postSearchIndexable({...post,...change},member,[]),false,JSON.stringify(change));
 assert.equal(postSearchIndexable(post,member,[{},{sensitivePhoto:true}]),false);
});
test("the post response carries the flag from this policy",()=>{
 const src=require("node:fs").readFileSync("src/platform/service.ts","utf8");
 assert.match(src,/const searchIndexable=postSearchIndexable\(p,\{guest:guestAuthor,allowSearch:pref\?\.allow_search!==false,creatorActive:c\?!!c\.is_active:null\},media\);/);
 assert.match(src,/commercialRestricted,searchIndexable,requiredRank/);
});
