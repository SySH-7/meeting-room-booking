package cn.meeting.booking;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT, properties={
    "spring.datasource.url=jdbc:mysql://127.0.0.1:${BOOKING_TEST_PORT:3306}/${BOOKING_TEST_DB}?connectionTimeZone=UTC&characterEncoding=UTF-8",
    "spring.datasource.username=${BOOKING_TEST_USER}",
    "spring.datasource.password=${BOOKING_TEST_PASSWORD:}",
    "spring.sql.init.mode=always", "spring.sql.init.schema-locations=classpath:schema.sql",
    "server.address=127.0.0.1", "booking.release-delay-ms=3600000"
})
@EnabledIfEnvironmentVariable(named="BOOKING_TEST_DB", matches="booking_test_[a-z0-9_]+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class MySqlApiTest {
    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired BCryptPasswordEncoder encoder;
    @Autowired ObjectMapper json;
    @Autowired ReleaseJob job;
    @MockitoBean Clock clock;
    private final HttpClient client = HttpClient.newHttpClient();
    private final String password = UUID.randomUUID().toString();
    private String a, b, admin;

    private void at(String time) {
        var zone = ZoneId.of("Asia/Shanghai");
        when(clock.getZone()).thenReturn(zone);
        when(clock.instant()).thenReturn(LocalDateTime.parse("2030-05-20T" + time).atZone(zone).toInstant());
    }

    @BeforeAll
    void init() throws Exception {
        String hash = encoder.encode(password);
        for (int i = 0; i <= 33; i++) {
            db.update("""
                    INSERT INTO sys_user(username,display_name,password_hash,role_id)
                    VALUES(?, ?, ?, (SELECT id FROM sys_role WHERE code=?))
                    """, "test" + i, "联调用户 " + i, i % 2 == 0 ? "{bcrypt}" + hash : hash, i == 0 ? "ADMIN" : "USER");
        }
        db.update("""
                INSERT INTO meeting_room(room_code,name,location,capacity,enabled) VALUES
                ('R1','小厅','一层',10,1), ('R2','大厅','二层',30,1), ('R3','小间','二层',6,1),
                ('R4','空房','三层',10,1), ('R5','停用','三层',10,0)
                """);
        db.update("INSERT INTO equipment(code,name) VALUES ('PROJECTOR','投影仪')");
        db.update("""
                INSERT INTO room_equipment(room_id,equipment_id)
                SELECT r.id,e.id FROM meeting_room r CROSS JOIN equipment e
                WHERE r.room_code<>'R4' AND e.code='PROJECTOR'
                """);
        a = login(1);
        b = login(2);
        admin = login(0);
    }

    @BeforeEach
    void resetClock() {
        at("07:00");
    }

    private HttpResponse<String> call(String cookie, String path, String body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/" + path))
                .timeout(Duration.ofSeconds(15));
        if (cookie != null) request.header("Cookie", cookie);
        if (body != null) {
            request.header("X-Requested-With", "XMLHttpRequest").header("Content-Type", "application/json")
                   .method(path.matches("admin/(users|rooms)/[0-9]+") ? "PUT" : "POST",
                           HttpRequest.BodyPublishers.ofString(body));
        }
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private JsonNode expect(int status, String cookie, String path, String body) throws Exception {
        var response = call(cookie, path, body);
        assertEquals(status, response.statusCode(), path + " " + response.body());
        return json.readTree(response.body());
    }

    private String login(int number) throws Exception {
        var response = call(null, "auth/login", json.writeValueAsString(
                Map.of("username", "test" + number, "password", password)));
        assertEquals(200, response.statusCode(), response.body());
        return response.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
    }

    private String input(int room, String start, String end) {
        return """
                {"roomId":%d,"subject":"内部会议","start":"2030-05-%s","end":"2030-05-%s",
                 "attendees":8,"equipment":["投影仪"]}
                """.formatted(room, start, end);
    }

    @Test
    void sessionRevocation() throws Exception {
        expect(401, null, "rooms/calendar", null);
        expect(401, null, "auth/login", "{\"username\":\"test1\",\"password\":\"bad\"}");
        var user = login(33);
        expect(204, user, "auth/logout", "");
        expect(401, user, "auth/me", null);
        var disabled = login(33);
        db.update("UPDATE sys_user SET enabled=0,auth_version=auth_version+1 WHERE username='test33'");
        expect(401, disabled, "auth/me", null);
        db.update("UPDATE sys_user SET enabled=1 WHERE username='test33'");
        expect(401, disabled, "auth/me", null);
    }

    @Test
    void privacySearchConflictAndCancel() throws Exception {
        String search = "rooms?start=2030-05-21T09:00&end=2030-05-21T10:00&attendees=8"
                + "&equipment=%E6%8A%95%E5%BD%B1%E4%BB%AA&recommend=true";
        var rooms = expect(200, a, search, null).get("items");
        assertEquals(2, rooms.size());
        assertEquals(1, rooms.get(0).at("/room/id").asInt());
        for (int id : List.of(3, 4, 5)) {
            expect(400, a, "bookings", input(id, "21T09:00", "21T10:00"));
        }
        String request = input(1, "21T09:00", "21T10:00");
        expect(400, a, "bookings", request.replace("{", "{\"userId\":2,"));
        long id = expect(201, a, "bookings", request).get("id").asLong();
        String path = "bookings/" + id;
        expect(404, b, path, null);
        expect(404, b, path + "/cancel", "");
        expect(404, b, path + "/check-in", "");
        expect(403, b, "admin/" + path + "/cancel", "{}");
        var calendar = expect(200, b, "rooms/calendar?date=2030-05-21", null);
        assertFalse(calendar.toString().contains("内部会议"));
        assertEquals("OCCUPIED", calendar.at("/0/slots/2/state").asText());
        for (String candidate : List.of(request, input(1, "21T09:30", "21T10:30"),
                input(1, "21T08:30", "21T10:30"), input(1, "21T09:00", "21T09:30"))) {
            var conflict = expect(409, b, "bookings", candidate);
            assertEquals("TIME_CONFLICT", conflict.get("code").asText());
            assertEquals(1, conflict.get("alternatives").size());
            assertEquals(2, conflict.at("/alternatives/0/room/id").asInt());
        }
        expect(201, b, "bookings", input(1, "21T10:00", "21T10:30"));
        expect(204, a, path + "/cancel", "");
        expect(409, a, path + "/cancel", "");
        expect(409, a, path + "/check-in", "");
        var newId = expect(201, b, "bookings", request).get("id").asLong();
        String adminPath = "admin/bookings/" + newId + "/cancel";
        expect(400, admin, adminPath, "{}");
        expect(204, admin, adminPath, "{\"reason\":\"设备检修\"}");
        assertEquals("设备检修", expect(200, b, "bookings/" + newId, null).get("reason").asText());
        assertEquals("test0", db.queryForObject("""
                SELECT u.username FROM booking b JOIN sys_user u ON u.id=b.cancelled_by WHERE b.id=?
                """, String.class, newId));
    }

    @Test
    void repeatedRequestKeepsIdAndEquipment() throws Exception {
        String request = input(1, "25T09:00", "25T10:00").replace("{", "{\"requestId\":\"test-key-25\",");
        var created = expect(201, a, "bookings", request);
        long id = created.get("id").asLong();
        assertEquals(id, expect(201, a, "bookings", request).get("id").asLong());
        var changed = expect(409, a, "bookings", request.replace("[\"投影仪\"]", "[]"));
        assertEquals("REQUEST_CONFLICT", changed.get("code").asText());
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM booking_equipment WHERE booking_id=?", Integer.class, id));
        assertEquals(1, db.queryForObject("""
                SELECT COUNT(*) FROM operation_log WHERE action='CREATE' AND target_id=? AND result='SUCCESS'
                """, Integer.class, id));
        assertEquals(LocalDateTime.parse("2030-05-25T01:00"), db.queryForObject(
                "SELECT start_at FROM booking WHERE id=?", (rs, n) -> rs.getObject(1, LocalDateTime.class), id));
    }

    @Test
    void checkInAndRelease() throws Exception {
        long first = expect(201, a, "bookings", input(1, "20T14:00", "20T16:00")).get("id").asLong();
        long second = expect(201, b, "bookings", input(2, "20T14:00", "20T16:00")).get("id").asLong();
        String path = "bookings/" + first;
        at("13:49");
        expect(409, a, path + "/check-in", "");
        at("13:50");
        expect(200, a, path + "/check-in", "");
        expect(409, a, path + "/check-in", "");
        expect(409, admin, "admin/" + path + "/cancel", "{\"reason\":\"检修\"}");
        at("14:15");
        expect(409, b, "bookings/" + second + "/check-in", "");
        job.releaseDue();
        job.releaseDue();
        assertEquals("CHECKED_IN", expect(200, a, path, null).get("status").asText());
        assertEquals("RELEASED", expect(200, b, "bookings/" + second, null).get("status").asText());
        assertEquals(1, db.queryForObject("""
                SELECT COUNT(*) FROM operation_log WHERE action='RELEASE' AND target_id=? AND actor_user_id IS NULL
                """, Integer.class, second));
        expect(201, a, "bookings", input(2, "20T14:30", "20T16:00"));
        at("16:00");
        assertEquals(1, expect(200, a, "bookings?date=2030-05-20&status=ENDED", null).size());
        job.releaseDue();
        assertEquals("COMPLETED", db.queryForObject("SELECT status FROM booking WHERE id=?", String.class, first));
        assertEquals("ENDED", expect(200, a, path, null).get("status").asText());
    }

    @Test
    void releaseAndLateCheckInRace() throws Exception {
        var id = expect(201, a, "bookings", input(1, "20T08:00", "20T09:00")).get("id").asLong();
        at("08:15");
        var pool = Executors.newFixedThreadPool(3);
        var ready = new CyclicBarrier(3);
        try {
            var signIn = pool.submit(() -> {
                ready.await(5, TimeUnit.SECONDS);
                return call(a, "bookings/" + id + "/check-in", "");
            });
            var releases = new ArrayList<Future<Void>>();
            for (int i = 0; i < 2; i++) {
                releases.add(pool.submit(() -> {
                    ready.await(5, TimeUnit.SECONDS);
                    job.releaseDue();
                    return null;
                }));
            }
            assertEquals(409, signIn.get(15, TimeUnit.SECONDS).statusCode());
            for (var release : releases) release.get(15, TimeUnit.SECONDS);
            var detail = expect(200, a, "bookings/" + id, null);
            assertEquals("RELEASED", detail.get("status").asText());
            assertTrue(detail.get("checkedInAt").isNull());
            assertEquals(1, db.queryForObject("""
                    SELECT COUNT(*) FROM operation_log WHERE action='RELEASE' AND target_id=?
                    """, Integer.class, id));
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void thirtyConcurrentUsers() throws Exception {
        var cookies = new ArrayList<String>();
        for (int i = 3; i <= 32; i++) cookies.add(login(i));
        var pool = Executors.newFixedThreadPool(30);
        var ready = new CyclicBarrier(30);
        var futures = new ArrayList<Future<HttpResponse<String>>>();
        try {
            for (var cookie : cookies) {
                futures.add(pool.submit(() -> {
                    ready.await(10, TimeUnit.SECONDS);
                    return call(cookie, "bookings", input(1, "22T11:00", "22T12:00"));
                }));
            }
            int created = 0, conflicts = 0;
            for (var future : futures) {
                var response = future.get(20, TimeUnit.SECONDS);
                if (response.statusCode() == 201) created++;
                else if (response.statusCode() == 409 && response.body().contains("TIME_CONFLICT")) conflicts++;
                else fail("非预期响应 " + response.statusCode() + response.body());
            }
            assertEquals(1, created);
            assertEquals(29, conflicts);
            assertEquals(1, db.queryForObject("""
                    SELECT COUNT(*) FROM booking WHERE start_at='2030-05-22 03:00' AND room_id=1 AND status='BOOKED'
                    """, Integer.class));
            assertEquals("OCCUPIED", expect(200, a, "rooms/1?date=2030-05-22", null).at("/slots/6/state").asText());
            // 另测非冲突负载。每个账号先查房再预订不同的半小时时段。
            var normal = new ArrayList<Future<long[]>>();
            for (int i = 0; i < cookies.size(); i++) {
                String cookie = cookies.get(i);
                String day = i < 28 ? "23T" : "24T";
                LocalTime start = Rules.OPEN.plusMinutes(30L * (i % 28));
                String from = day + start;
                String to = day + start.plusMinutes(30);
                normal.add(pool.submit(() -> {
                    ready.await(10, TimeUnit.SECONDS);
                    long t0 = System.nanoTime();
                    expect(200, cookie, "rooms?start=2030-05-" + from + "&end=2030-05-" + to
                            + "&attendees=8", null);
                    long t1 = System.nanoTime();
                    expect(201, cookie, "bookings", input(1, from, to));
                    return new long[]{t1 - t0, System.nanoTime() - t1};
                }));
            }
            long maxQuery = 0, maxCreate = 0;
            for (var result : normal) {
                var ns = result.get(30, TimeUnit.SECONDS);
                maxQuery = Math.max(maxQuery, ns[0]);
                maxCreate = Math.max(maxCreate, ns[1]);
            }
            System.out.printf("30 users, max search %.1f ms, max create %.1f ms%n",
                    maxQuery / 1e6, maxCreate / 1e6);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void administrationAndRevocation() throws Exception {
        for (String path : List.of("rooms","users","bookings","logs","stats")) {
            expect(401, null, "admin/" + path, null);
            expect(403, a, "admin/" + path, null);
        }
        String demote = "{\"role\":\"USER\",\"enabled\":true}";
        String disable = "{\"role\":\"USER\",\"enabled\":false}";
        assertEquals("LAST_ADMIN", expect(409, admin, "admin/users/1", demote).get("code").asText());
        expect(409, admin, "admin/users/1", disable);
        String body = json.writeValueAsString(Map.of("username","test34","displayName","新增账号",
                "password",password,"role","USER"));
        expect(403, a, "admin/users", body);
        long id = expect(201, admin, "admin/users", body).asLong();
        expect(409, admin, "admin/users", body.replace("test34","TEST34"));
        var users = expect(200, admin, "admin/users", null).toString();
        assertFalse(users.contains(password) || users.contains("hash") || users.contains("$2a$"));
        var cookie = login(34);
        String path = "admin/users/" + id;
        expect(204, admin, path, disable);
        expect(401, cookie, "auth/me", null);
        expect(401, null, "auth/login", json.writeValueAsString(Map.of("username","test34","password",password)));
        expect(204, admin, path, demote);
        expect(401, cookie, "auth/me", null);
        cookie = login(34);
        expect(204, admin, path, "{\"role\":\"ADMIN\",\"enabled\":true}");
        expect(401, cookie, "auth/me", null);
        cookie = login(34);
        expect(200, cookie, "admin/users", null);
        expect(204, admin, path, demote);
        expect(401, cookie, "admin/users", null);
        assertEquals(4, db.queryForObject("""
                SELECT COUNT(*) FROM operation_log WHERE action='UPDATE_USER' AND target_id=? AND result='SUCCESS'
                """, Integer.class, id));
    }

    @Test
    void roomChangesProtectBookings() throws Exception {
        String room = """
                {"roomNo":"X6","name":"新会议室","location":"北区","capacity":10,"enabled":true,"equipmentIds":[1]}
                """;
        expect(400, admin, "admin/rooms", room.replace(":10",":0"));
        expect(400, admin, "admin/rooms", room.replace("[1]","[9999]"));
        int id = expect(201, admin, "admin/rooms", room).asInt();
        expect(409, admin, "admin/rooms", room);
        String path = "admin/rooms/" + id;
        assertEquals(1, expect(200, admin, "admin/rooms", null).at("/assignments/" + id + "/0").asInt());
        String request = input(id, "27T08:00", "27T09:00");
        long booking = expect(201, a, "bookings", request).get("id").asLong();
        for (String edit : List.of(room.replace("true","false"),room.replace("[1]","[]"),room.replace(":10",":7"))) {
            assertTrue(expect(409, admin, path, edit).get("message").asText().contains(String.valueOf(booking)));
        }
        expect(409, admin, "admin/users/2", "{\"role\":\"USER\",\"enabled\":false}");
        expect(204, admin, path, room.replace(":10",":8"));
        expect(204, admin, "admin/bookings/" + booking + "/cancel", "{\"reason\":\"检修\"}");
        expect(204, admin, path, room.replace("true","false"));
        expect(400, b, "bookings", request);
        expect(204, admin, path, room);
        long second = expect(201, b, "bookings", request).get("id").asLong();
        String range = "?from=2030-05-27&to=2030-05-27&roomId=" + id;
        var rows = expect(200, admin, "admin/bookings" + range + "&status=CANCELLED&applicant=test1", null);
        assertEquals(1, rows.size());
        assertEquals("test0", rows.at("/0/cancelledBy").asText());
        assertEquals("检修", rows.at("/0/booking/reason").asText());
        var counts = expect(200, admin, "admin/stats" + range, null).get(0);
        assertEquals(2, counts.get("total").asInt());
        assertEquals(1, counts.get("cancelled").asInt());
        assertEquals(0, counts.get("released").asInt());
        var logs = expect(200, admin, "admin/logs?from=2030-05-20&to=2030-05-20&action=ADMIN_CANCEL&bookingId=" + booking, null);
        assertEquals(1, logs.size());
        assertEquals("test0", logs.at("/0/actor").asText());
        // 恢复可推荐的房间集合，避免影响其他用例的候选数。
        expect(204, b, "bookings/" + second + "/cancel", "");
        expect(204, admin, path, room.replace("true","false"));
    }

    @Test
    void releaseCountsAndEmptyRange() throws Exception {
        String range = "?from=2030-05-26&to=2030-05-26&roomId=2";
        expect(400, admin, "admin/stats?from=2030-05-26&to=2030-05-25", null);
        assertEquals(0, expect(200, admin, "admin/stats" + range, null).at("/0/total").asInt());
        long id = expect(201, b, "bookings", input(2,"26T14:00","26T16:00")).get("id").asLong();
        db.update("""
                UPDATE booking SET status='RELEASED', released_at='2030-05-26 06:15:00',
                status_reason='超时' WHERE id=?
                """, id);
        var counts = expect(200, admin, "admin/stats" + range, null).get(0);
        assertEquals(1, counts.get("released").asInt());
        assertEquals(105 * 60000, counts.get("releasedMillis").asLong());
        assertEquals(0, counts.get("cancelled").asInt());
        assertEquals(id, expect(200, admin, "admin/bookings" + range + "&status=RELEASED", null)
                .at("/0/booking/id").asLong());
    }

    @Test
    void concurrentDemotionsKeepOneAdministrator() throws Exception {
        String body = json.writeValueAsString(Map.of("username","test35","displayName","并发测试管理员",
                "password",password,"role","ADMIN"));
        long id = expect(201, admin, "admin/users", body).asLong();
        var other = login(35);
        var pool = Executors.newFixedThreadPool(2);
        var ready = new CyclicBarrier(2);
        String demote = "{\"role\":\"USER\",\"enabled\":true}";
        try {
            var first = pool.submit(() -> {
                ready.await(5, TimeUnit.SECONDS);
                return call(admin, "admin/users/1", demote);
            });
            var second = pool.submit(() -> {
                ready.await(5, TimeUnit.SECONDS);
                return call(other, "admin/users/" + id, demote);
            });
            var one = first.get(15, TimeUnit.SECONDS);
            var two = second.get(15, TimeUnit.SECONDS);
            assertEquals(Set.of(204, 409), Set.of(one.statusCode(), two.statusCode()));
            assertTrue((one.body() + two.body()).contains("LAST_ADMIN"));
            assertEquals(1, db.queryForObject("""
                    SELECT COUNT(*) FROM sys_user u JOIN sys_role r ON r.id=u.role_id
                    WHERE r.code='ADMIN' AND u.enabled=1
                    """, Integer.class));
            // 使用保留下来的管理员恢复测试账号，避免影响后续用例。
            if (one.statusCode() == 204) {
                expect(204, other, "admin/users/1", "{\"role\":\"ADMIN\",\"enabled\":true}");
                admin = login(0);
                expect(204, admin, "admin/users/" + id, demote);
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void creditScoringViolationsAndAdminAdjust() throws Exception {
        // 1. 支持 6 位简化密码创建用户并登录
        String newUser = json.writeValueAsString(Map.of(
                "username", "credit_tester", "displayName", "信用测试员", "password", "123456", "role", "USER"));
        long uid = expect(201, admin, "admin/users", newUser).asLong();
        var loginResp = call(null, "auth/login", "{\"username\":\"credit_tester\",\"password\":\"123456\"}");
        assertEquals(200, loginResp.statusCode(), loginResp.body());
        String cookie = loginResp.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        assertEquals(100, json.readTree(loginResp.body()).get("creditScore").asInt());

        // 2. 提前超过 30 分钟取消不扣分
        at("08:00");
        long b1 = expect(201, cookie, "bookings", input(1, "20T10:00", "20T11:00")).get("id").asLong();
        expect(204, cookie, "bookings/" + b1 + "/cancel", "");
        assertEquals(100, expect(200, cookie, "credit/me", null).get("creditScore").asInt());

        // 3. 距开会 30 分钟内临近取消扣 10 分 (100 -> 90)
        long b2 = expect(201, cookie, "bookings", input(1, "20T10:00", "20T11:00")).get("id").asLong();
        at("09:35");
        expect(204, cookie, "bookings/" + b2 + "/cancel", "");
        var afterLate = expect(200, cookie, "credit/me", null);
        assertEquals(90, afterLate.get("creditScore").asInt());
        assertEquals(1, afterLate.get("violationCount").asInt());

        // 4. 按时签到加 5 分 (90 -> 95)
        long b3 = expect(201, cookie, "bookings", input(1, "20T11:00", "20T12:00")).get("id").asLong();
        at("10:55");
        expect(200, cookie, "bookings/" + b3 + "/check-in", "");
        assertEquals(95, expect(200, cookie, "credit/me", null).get("creditScore").asInt());

        // 5. 超时未签到自动释放扣 20 分 (95 -> 75)
        at("12:00");
        long b4 = expect(201, cookie, "bookings", input(1, "20T13:00", "20T14:00")).get("id").asLong();
        at("13:16");
        job.releaseDue();
        var afterNoShow = expect(200, cookie, "credit/me", null);
        assertEquals(75, afterNoShow.get("creditScore").asInt());
        assertEquals(2, afterNoShow.get("violationCount").asInt());
        assertEquals(b4, afterNoShow.at("/records/0/bookingId").asLong());
        assertEquals("NO_SHOW", afterNoShow.at("/records/0/changeType").asText());

        // 6. 管理员调低至 55 分触发 <60 分预订拦截，普通用户无权访问管理信用接口
        expect(403, cookie, "admin/credits?from=2030-05-20&to=2030-05-20", null);
        expect(200, admin, "admin/users/" + uid + "/credit",
                "{\"targetScore\":55,\"reason\":\"测试信用受限拦截\"}");
        var blocked = expect(403, cookie, "bookings", input(1, "20T15:00", "20T16:00"));
        assertEquals("CREDIT_RESTRICTED", blocked.get("code").asText());
        var adminLogs = expect(200, admin, "admin/credits?from=2030-05-20&to=2030-05-20&keyword=credit_tester", null);
        assertTrue(adminLogs.size() >= 4);

        // 7. 管理员恢复至 100 分后可重新正常预订
        expect(200, admin, "admin/users/" + uid + "/credit",
                "{\"targetScore\":100,\"reason\":\"核实恢复满分\"}");
        long b5 = expect(201, cookie, "bookings", input(1, "20T15:00", "20T16:00")).get("id").asLong();
        expect(204, cookie, "bookings/" + b5 + "/cancel", "");
    }
}
