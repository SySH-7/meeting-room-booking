package cn.meeting.booking;

import com.fasterxml.jackson.annotation.JsonIgnore;

public record Actor(long id, String username, String displayName, String role, @JsonIgnore long authVersion) {
    public boolean isAdmin() {
        return "ADMIN".equals(role);
    }
}
