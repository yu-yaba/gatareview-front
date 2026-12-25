export type ReviewSchema = {
  id: number
  rating: number;
  content: string;
  lecture_id: number;
  textbook: string;
  attendance: string;
  grading_type: string;
  content_difficulty: string;
  content_quality: string;
  period_year: string;
  period_term: string;
  // 公開レビュー（授業詳細）には含まれない。マイページの本人レビューだけが持つ。
  created_at?: Date;
  updated_at?: Date;
  thanks_count?: number;
  // 閲覧中のユーザーがありがとうを送ったかどうか。ログイン中の一覧だけが持つ。
  thanked?: boolean;
  // 閲覧中のユーザー本人のレビューかどうか。投稿者の ID・名前・アイコンは受け取らない。
  is_own?: boolean;
}

export interface ReviewAccessState {
  restriction_enabled: boolean;
  access_granted: boolean;
}

export interface LectureReviewsResponse {
  reviews: ReviewSchema[];
  access: ReviewAccessState;
}

// APIレスポンス型
export interface CreateReviewResponse {
  success: boolean;
  review?: ReviewSchema;
  errors?: string[];
  message?: string;
}
