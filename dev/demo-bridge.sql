-- 合并前用于后端 9cdefcf 的四表联调。V1.0 直接使用 database/schema.sql 与 database/demo.sql。
-- 以下操作在全新的本机联调库中一次性复制演示数据。
USE booking_link;
START TRANSACTION;
INSERT INTO users(id,username,password_hash,role,enabled)
SELECT u.id,u.username,SUBSTRING(u.password_hash,9),r.code,u.enabled
FROM demo_source.sys_user u JOIN demo_source.sys_role r ON r.id=u.role_id
WHERE u.username IN ('demo_alice','demo_bob','demo_admin') AND LEFT(u.password_hash,8)='{bcrypt}';
INSERT INTO rooms(id,room_no,name,location,capacity,enabled,equipment)
SELECT r.id,r.room_code,r.name,r.location,r.capacity,r.enabled,
COALESCE((SELECT JSON_ARRAYAGG(e.name) FROM demo_source.room_equipment re JOIN demo_source.equipment e ON re.equipment_id=e.id WHERE re.room_id=r.id),JSON_ARRAY())
FROM demo_source.meeting_room r WHERE r.room_code LIKE 'DEMO-%';
INSERT INTO bookings(id,user_id,room_id,subject,start_at,end_at,attendees,status,created_at,checked_in_at,cancelled_at,cancelled_by,released_at,reason)
SELECT id,user_id,room_id,subject,start_at+INTERVAL 8 HOUR,end_at+INTERVAL 8 HOUR,attendee_count,
IF(status='COMPLETED','CHECKED_IN',status),created_at+INTERVAL 8 HOUR,checked_in_at+INTERVAL 8 HOUR,cancelled_at+INTERVAL 8 HOUR,IF(status='CANCELLED',user_id,NULL),released_at+INTERVAL 8 HOUR,status_reason
FROM demo_source.booking WHERE request_key IN ('demo-upcoming','demo-cancelled','demo-released','demo-completed');
INSERT INTO operation_logs(actor_id,action,target_type,target_id,success,reason,created_at)
SELECT actor_user_id,CASE action WHEN 'CREATE_BOOKING' THEN 'CREATE' WHEN 'CANCEL_BOOKING' THEN 'CANCEL' WHEN 'AUTO_RELEASE' THEN 'RELEASE' ELSE action END,target_type,target_id,result='SUCCESS',reason,occurred_at+INTERVAL 8 HOUR
FROM demo_source.operation_log WHERE target_type='BOOKING' AND target_id IN (SELECT id FROM bookings);
COMMIT;
