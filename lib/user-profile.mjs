import { WorkspaceError } from './workspace-store.mjs';

export async function readUserProfile(pool, userId) {
  return (await pool.query('SELECT birthday_month, birthday_day, share_birthday, version FROM tm_user_profile WHERE user_id=$1', [userId])).rows[0] || {birthday_month:null,birthday_day:null,share_birthday:true,version:0};
}
export async function saveUserProfile(pool, userId, body) {
  const fail = message => { throw new WorkspaceError(400,message); };
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['birthdayMonth','birthdayDay','shareBirthday','version','displayName'].includes(key))) fail('Invalid profile fields.');
  const {birthdayMonth:month,birthdayDay:day,shareBirthday:shared,version} = body;
  if (!Number.isInteger(version) || version < 0 || typeof shared !== 'boolean') fail('Invalid profile fields.');
  if (!(month === null && day === null)) {
    const length = Number.isInteger(month) && month >= 1 && month <= 12 ? new Date(Date.UTC(2000,month,0)).getUTCDate() : 0;
    if (!length || !Number.isInteger(day) || day < 1 || day > length) fail('Choose a valid birthday month and day.');
  }
  const name = body.displayName;
  if (name !== undefined && (typeof name !== "string" || !name.trim() || name.trim().length > 80))
    fail("Enter a display name of up to 80 characters.");
  const save = `INSERT INTO tm_user_profile(user_id,birthday_month,birthday_day,share_birthday) SELECT $1,$2,$3,$4 WHERE $5=0 OR EXISTS(SELECT 1 FROM tm_user_profile WHERE user_id=$1)
    ON CONFLICT(user_id) DO UPDATE SET birthday_month=$2,birthday_day=$3,share_birthday=$4,version=tm_user_profile.version+1,updated_at=now() WHERE tm_user_profile.version=$5
    RETURNING birthday_month,birthday_day,share_birthday,version`;
  const values = [userId,month,day,shared,version];
  // A stale profile blocks the name update too. Preserve birthday-only API requests.
  const result = name === undefined ? await pool.query(save, values) : await pool.query(
    `WITH saved AS (${save})
     UPDATE "user" SET name=$6,"updatedAt"=now() FROM saved WHERE id=$1
     RETURNING saved.*`, [...values, name.trim()]);
  if (!result.rowCount) throw new WorkspaceError(409,'Your profile changed. Reload before saving again.');
  return result.rows[0];
}
