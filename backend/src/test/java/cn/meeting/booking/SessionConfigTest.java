package cn.meeting.booking;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.HandlerMapping;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SessionConfigTest {
    private final Accounts accounts = mock(Accounts.class);
    private final HttpServletRequest request = mock(HttpServletRequest.class);
    private final HttpSession session = mock(HttpSession.class);
    private final SessionConfig config = new SessionConfig(accounts);

    private void expectUnauthorized() {
        when(request.getMethod()).thenReturn("GET");
        when(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE)).thenReturn("/api/admin/rooms");
        when(request.getSession(false)).thenReturn(session);
        var error = assertThrows(ApiError.class, () -> config.preHandle(request, mock(HttpServletResponse.class), null));
        assertEquals(401, error.status.value());
        assertEquals("UNAUTHORIZED", error.code);
        verify(request, never()).setAttribute(eq("actor"), any());
    }

    @Test
    void sessionInvalidatedBeforeRead() {
        when(session.getAttribute("user")).thenThrow(new IllegalStateException());
        expectUnauthorized();
        verifyNoInteractions(accounts);
    }

    @Test
    void parallelRequestAlreadyRevokedSession() {
        var user = new Accounts.SessionUser(1, 0);
        when(session.getAttribute("user")).thenReturn(user);
        when(accounts.resolve(user)).thenThrow(Accounts.unauthorized());
        doThrow(new IllegalStateException()).when(session).invalidate();
        expectUnauthorized();
    }
}
