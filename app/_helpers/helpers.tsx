import { error } from "./notifications";
import { LectureData } from "../_types/LectureData";
import { ReviewData } from "../_types/ReviewData";
import { ReviewErrors } from "../_types/ReviewError";
import { LectureErrors } from "../_types/LectureErrors";
import { reviewContentError } from "./reviewContent";

// APIのエラー応答から画面に出す文を選ぶ。検証エラーは errors、アクセス制限（429）は error、404などは message で届く。
export const apiErrorMessage = (body: any, fallback: string): string =>
  body?.errors?.[0] || body?.error || body?.message || fallback;

export const isEmptyObject = (obj: Record<string, any>): boolean => {
  for (let key in obj) {
    if (obj[key] !== "") {
      return false;
    }
  }
  return true;
};

export const validateLecture = (lecture: LectureData) => {
  const LectureErrors: LectureErrors = {
    title: "",
    lecturer: "",
    faculty: ""
  };

  if (lecture.title === '') {
    LectureErrors.title = '授業名を入力してください';
  } else if (lecture.title.length > 25) {
    LectureErrors.title = '授業名は25文字以内で入力してください';
  }

  if (lecture.lecturer === '') {
    LectureErrors.lecturer = '教授/講師名を入力してください';
  } else if (lecture.lecturer.length > 15) {
    LectureErrors.lecturer = '教授/講師名は15文字以内で入力してください';
  }

  if (lecture.faculty === '') {
    LectureErrors.faculty = '開講番号:学部を入力してください';
  }

  return LectureErrors;
};

export const validateReview = (review: ReviewData) => {
  const ReviewErrors: ReviewErrors = {
    period_year: "",
    period_term: "",
    textbook: "",
    attendance: "",
    grading_type: "",
    content_difficulty: "",
    content_quality: "",
    content: ""
  }; // 空のオブジェクトを作成し、エラーがある場合にエラーメッセージを格納する

  // ReactStars（rating）は必須 - デフォルトで3に設定されているので、特別なバリデーションは不要

  // コメントのみ必須（空白だけの入力や絵文字の数え方をバックエンドと揃える）
  ReviewErrors.content = reviewContentError(review.content);

  return ReviewErrors;
};

export const handleAjaxError = (err: string) => {
  error(err);
  console.error(err);
};
