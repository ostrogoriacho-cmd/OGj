// Only the administrator of the local program receives this view.
export type ReadingFolderInfo={
  available:boolean;
  enabled:boolean;
  path:string;
  checkedAt?:string;
  accepted:number;
  duplicates:number;
  rejected:number;
  more:boolean;
  error:string;
};
export const readingFileLimit=16*1024;
