// 입력값 규칙(길이·모양)과 공통 오류 응답. 화면과 서버가 같은 숫자를 쓰도록 한곳에 모은다.
import { fail } from './http.js';

export const LIMITS = {
  name: 20, note: 200, taskTitle: 60, subject: 10, unit: 4,
  loginIdMin: 3, loginIdMax: 20, kidPwMin: 4, parentPwMin: 8, adminPwMin: 12, pwMax: 72,
  familyName: 20, applyNote: 60, maxKids: 6, maxParents: 4, mailTo: 2,
};

// 1~2학년이 고르는 소감 세 가지
export const EASY_NOTES = ['재미있었어요', '보통이에요', '어려웠어요'];

export const badInput = (message) => fail(400, 'BAD_INPUT', message);
export const loginRequired = () => fail(401, 'LOGIN_REQUIRED', '로그인이 필요해요');
export const notFound = () => fail(404, 'NOT_FOUND', '찾을 수 없어요');
export const tooMany = () => fail(429, 'TOO_MANY', '여러 번 틀렸어요. 10분 뒤에 다시 해 주세요');

export const ID_RULE = '아이디는 영어 소문자, 숫자, 밑줄로 3~20자예요';
export const idTaken = () => fail(409, 'ID_TAKEN', '이미 있는 아이디예요. 다른 아이디를 써 주세요');

// 아이디: 영어 소문자·숫자·밑줄 3~20자. 대문자는 소문자로 바꿔 받는다. 맞지 않으면 null.
export function cleanLoginId(value) {
  if (typeof value !== 'string') return null;
  const id = value.trim().toLowerCase();
  return /^[a-z0-9_]{3,20}$/.test(id) ? id : null;
}

// 앞뒤 공백을 뗀 글자. 비었거나 max를 넘거나 제어 문자가 있으면 null.
export function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || [...text].length > max || /[\u0000-\u001f\u007f]/.test(text)) return null;
  return text;
}

export function validPassword(value, min) {
  return typeof value === 'string' && value.length >= min && value.length <= LIMITS.pwMax;
}

// 가족 코드·설치 코드: 공백을 떼고 대문자로 맞춘다.
export function cleanCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

// 두 글자열이 같은지 끝까지 비교한다.
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
