export function isLibraryOriginal(metadata:any){
 return typeof metadata?.aiLibrary?.active==='boolean'||metadata?.aiLibrary?.deleted===true||metadata?.aiLibraryVideo?.retained===true;
}
export function libraryPostScope(metadata:any):string|undefined{
 return typeof metadata?.libraryPostCopy?.postId==='string'?metadata.libraryPostCopy.postId:undefined;
}
