// 워커가 맡는 모든 경로. 경로를 새로 만들면 여기에도 적어야 한다(security 시험이 빠진 경로를 잡는다).
// who: 누가 부를 수 있는가. public(누구나) · kid(아이) · parent(부모) · either(사진: 아이 본인 또는 부모) · admin(관리자)
export const ROUTES = [
  ['GET', '/api/health', 'public'], ['GET', '/api/net', 'public'],
  ['POST', '/api/kid/signup', 'public'], ['POST', '/api/kid/login', 'public'], ['POST', '/api/kid/logout', 'public'],
  ['GET', '/api/kid/me', 'kid'], ['POST', '/api/kid/grade', 'kid'], ['GET', '/api/kid/today', 'kid'], ['POST', '/api/kid/report', 'kid'],
  ['POST', '/api/kid/door', 'kid'],
  ['POST', '/api/kid/items/1/done', 'kid'], ['POST', '/api/kid/items/1/undo', 'kid'], ['POST', '/api/kid/items/1/photo', 'kid'], ['POST', '/api/kid/items/1/quiz', 'kid'],
  ['GET', '/api/photo/1', 'either'],

  ['GET', '/api/parent/state', 'public'], ['POST', '/api/parent/login', 'public'], ['POST', '/api/parent/apply', 'public'],
  ['POST', '/api/parent/join', 'public'], ['POST', '/api/parent/logout', 'public'],
  ['GET', '/api/parent/tasks', 'parent'], ['POST', '/api/parent/tasks', 'parent'], ['PUT', '/api/parent/tasks/1', 'parent'],
  ['DELETE', '/api/parent/tasks/1', 'parent'], ['POST', '/api/parent/tasks/1/position', 'parent'],
  ['GET', '/api/parent/skips', 'parent'], ['POST', '/api/parent/skips', 'parent'], ['DELETE', '/api/parent/skips/1', 'parent'],
  ['GET', '/api/parent/overview', 'parent'], ['GET', '/api/parent/history', 'parent'], ['POST', '/api/parent/days/reopen', 'parent'],
  ['POST', '/api/parent/items/1/done', 'parent'], ['POST', '/api/parent/items/1/undo', 'parent'],
  ['GET', '/api/parent/settings', 'parent'], ['PUT', '/api/parent/settings', 'parent'], ['POST', '/api/parent/family-code/rotate', 'parent'],
  ['GET', '/api/parent/auth-events', 'parent'], ['POST', '/api/parent/mail/test', 'parent'],
  ['PUT', '/api/parent/kids/1', 'parent'], ['DELETE', '/api/parent/kids/1', 'parent'], ['POST', '/api/parent/kids/1/password', 'parent'],
  ['PUT', '/api/parent/password', 'parent'], ['PUT', '/api/parent/family', 'parent'], ['POST', '/api/parent/family/delete', 'parent'],
  ['POST', '/api/parent/invite', 'parent'], ['DELETE', '/api/parent/parents/1', 'parent'], ['POST', '/api/parent/parents/1/password', 'parent'],
  ['GET', '/api/parent/curriculum', 'parent'], ['POST', '/api/parent/curriculum/apply', 'parent'], ['GET', '/api/parent/catalog', 'parent'],

  ['GET', '/api/admin/state', 'public'], ['POST', '/api/admin/setup', 'public'], ['POST', '/api/admin/login', 'public'], ['POST', '/api/admin/logout', 'public'],
  ['GET', '/api/admin/families', 'admin'], ['GET', '/api/admin/settings', 'admin'], ['PUT', '/api/admin/settings', 'admin'],
  ['PUT', '/api/admin/password', 'admin'], ['POST', '/api/admin/mail/test', 'admin'], ['PUT', '/api/admin/mail', 'admin'], ['DELETE', '/api/admin/mail', 'admin'], ['GET', '/api/admin/auth-events', 'admin'],
  ['POST', '/api/admin/families/1/approve', 'admin'], ['POST', '/api/admin/families/1/reject', 'admin'], ['POST', '/api/admin/families/1/pause', 'admin'],
  ['POST', '/api/admin/families/1/resume', 'admin'], ['POST', '/api/admin/families/1/delete', 'admin'], ['POST', '/api/admin/families/1/owner-password', 'admin'],
];
export const bodyFor = (method) => (method === 'GET' || method === 'DELETE' ? undefined : {});
