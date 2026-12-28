package cn.meeting.booking;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
class SessionConfig implements WebMvcConfigurer, HandlerInterceptor {
    private final Accounts accounts;

    SessionConfig(Accounts accounts) {
        this.accounts = accounts;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**");
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        response.setHeader("Cache-Control", "no-store");
        String method = request.getMethod();
        // 同源部署，不允许跨域。写请求要求自定义头，避免跨站表单利用会话。
        if (!method.equals("GET") && !method.equals("HEAD")
                && !"XMLHttpRequest".equals(request.getHeader("X-Requested-With"))) {
            throw new ApiError(org.springframework.http.HttpStatus.FORBIDDEN, "HEADER_REQUIRED",
                    "写请求需要 X-Requested-With: XMLHttpRequest");
        }
        String route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE).toString();
        if (method.equals("POST") && route.equals("/api/auth/login")) {
            return true;
        }
        HttpSession session = request.getSession(false);
        if (session == null) throw Accounts.unauthorized();
        Object current;
        try {
            current = session.getAttribute("user");
        } catch (IllegalStateException invalidated) {
            // 同一会话的另一请求已使会话失效。
            throw Accounts.unauthorized();
        }
        if (!(current instanceof Accounts.SessionUser user)) {
            throw Accounts.unauthorized();
        }
        Actor actor;
        try {
            actor = accounts.resolve(user);
        } catch (ApiError ex) {
            try {
                session.invalidate();
            } catch (IllegalStateException alreadyInvalidated) {
                // 并行请求已经清理会话，保留本次请求原有的鉴权结果。
            }
            throw ex;
        }
        if ((route.startsWith("/api/admin/") || route.equals("/api/admin")) && !actor.isAdmin()) {
            throw ApiError.forbidden();
        }
        request.setAttribute("actor", actor);
        return true;
    }
}
