package cn.meeting.booking;

public record Actor(long id, String username, String role) {
    public boolean isAdmin() {
        return "ADMIN".equals(role);
    }
}
