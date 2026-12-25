export type BbsBoard = "daily" | "photo" | "notice";

export interface BbsPost {
  id: number;
  board: BbsBoard;
  title: string;
  content: string;
  images: string[];
  isAnonymous: boolean;
  authorName: string;
  authorCharName: string;
  authorAvatarUrl?: string;
  isMine: boolean;
  canDelete: boolean;
  canModerate: boolean;
  isPinned: boolean;
  isFeatured: boolean;
  likeCount: number;
  replyCount: number;
  likedByMe: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BbsReply {
  id: number;
  postId: number;
  content: string;
  images: string[];
  isAnonymous: boolean;
  authorName: string;
  authorCharName: string;
  authorAvatarUrl?: string;
  isMine: boolean;
  canDelete: boolean;
  createdAt: number;
}

export interface LocalPhoto {
  id: string;
  dataUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  filterName: string;
  createdAt: number;
  favorite?: boolean;
  locationLabel?: string;
}

export const BOARD_LABELS: Record<BbsBoard, string> = {
  daily: "校园日常",
  photo: "摄影相册",
  notice: "公告与建议",
};
