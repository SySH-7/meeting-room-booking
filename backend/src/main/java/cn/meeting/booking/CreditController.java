package cn.meeting.booking;

import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class CreditController {
    private final CreditService credit;

    CreditController(CreditService credit) {
        this.credit = credit;
    }

    @GetMapping("/credit/me")
    CreditService.UserCreditSummary myCredit(@RequestAttribute Actor actor) {
        return credit.summaryForUser(actor.id());
    }

    @GetMapping("/admin/credits")
    List<CreditService.CreditRecord> adminCredits(
            @RequestParam LocalDate from,
            @RequestParam LocalDate to,
            @RequestParam(defaultValue="") String keyword,
            @RequestParam(defaultValue="") String changeType) {
        return credit.listForAdmin(from, to, keyword, changeType);
    }

    @GetMapping("/admin/users/{id}/credits")
    CreditService.UserCreditSummary adminUserCredit(@PathVariable long id) {
        return credit.summaryForUser(id);
    }

    @PostMapping("/admin/users/{id}/credit")
    CreditService.UserCreditSummary adjustCredit(
            @RequestAttribute Actor actor,
            @PathVariable long id,
            @Valid @RequestBody CreditService.AdjustInput input) {
        return credit.adjustByAdmin(actor, id, input);
    }
}
