package cn.meeting.booking;

import com.fasterxml.jackson.annotation.JsonIgnore;

public record Actor(long id, String username, String displayName, String role,
                    @JsonIgnore long authVersion, int creditScore) {
    public Actor(long id, String username, String displayName, String role, long authVersion) {
        this(id, username, displayName, role, authVersion, Rules.CREDIT_INITIAL);
    }

    public boolean isAdmin() {
        return "ADMIN".equals(role);
    }

    public boolean isCreditRestricted() {
        return !Rules.canBookWithCredit(creditScore);
    }
}
