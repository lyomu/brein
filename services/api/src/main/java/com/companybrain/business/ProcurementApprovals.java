package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.operations.ApprovalChain;
import com.companybrain.operations.ApprovalSubjects;
import com.companybrain.operations.OperationsOverview.ApprovalItem;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Purchase orders whose current approval step the person may take, and, for finance, invoices received
 * and waiting to be approved: the procurement part of the Operations approvals inbox (ADR 0034).
 */
@Component
class ProcurementApprovals implements ApprovalSubjects {
  private final Procurement procurement;
  private final ApprovalChain chain;
  private final Access access;

  ProcurementApprovals(Procurement procurement, ApprovalChain chain, Access access) {
    this.procurement = procurement;
    this.chain = chain;
    this.access = access;
  }

  @Override
  @Transactional(readOnly = true)
  public List<ApprovalItem> approvals() {
    UUID me = access.me();
    var out = new ArrayList<ApprovalItem>();
    if (!access.has(me, Permissions.MEMBERS_VIEW)) return out;
    for (var o : procurement.orders()) {
      if (!o.canDecide()) continue;
      out.add(new ApprovalItem("order", o.id(), o.requesterName() + " asks for PO-" + o.number(), o.vendorName() + " · " + o.costCentreName() + " · " + o.description(),
          o.requesterName(), o.amountCents() + o.taxCents(), o.currency(), o.homeAmountCents(), o.requestedOn().atStartOfDay(ZoneId.of("UTC")).toInstant(),
          "/operations/procurement/orders/" + o.id(), o.waitingOn(), chain.steps(ApprovalChain.ORDER, o.id())));
    }
    if (access.has(me, Permissions.FINANCE_MANAGE)) {
      for (var i : procurement.invoices()) {
        if (!"received".equals(i.status())) continue;
        out.add(new ApprovalItem("invoice", i.id(), "Invoice " + i.reference() + " from " + i.vendorName(), (i.poReference() == null ? "No order" : i.poReference())
            + (i.dueOn() == null ? "" : " · due " + i.dueOn()) + (i.overOrder() ? " · more than the order" : ""),
            i.vendorName(), i.amountCents() + i.taxCents(), i.currency(), i.homeAmountCents(), i.receivedOn().atStartOfDay(ZoneId.of("UTC")).toInstant(),
            "/operations/procurement/invoices/" + i.id(), "finance", List.of()));
      }
    }
    return out;
  }
}
