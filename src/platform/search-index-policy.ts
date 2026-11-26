// 2026-11-26 user decision: public posts may be indexed by search engines, including AI-trial guest posts.
// Members (creators or not) follow their own "검색 허용" setting; inactive creators, locked, sensitive and hidden posts never are.
// The front adds its own quality floor (photo + enough text) and still requires anonymous access (lib/seo/service-metadata.ts).
export type SearchIndexPost={status:string;is_deleted:boolean;is_public:boolean;is_membership:boolean;is_sensitive:boolean};
export type SearchIndexAuthor={guest:boolean;allowSearch:boolean;creatorActive:boolean|null};

export function postSearchIndexable(post:SearchIndexPost,author:SearchIndexAuthor,media:{sensitivePhoto?:boolean}[]):boolean{
 if(post.status!=="PUBLISHED"||post.is_deleted||!post.is_public||post.is_membership||post.is_sensitive)return false;
 if(media.some(m=>m.sensitivePhoto))return false;
 if(author.guest)return true;
 return author.allowSearch&&author.creatorActive!==false;
}
