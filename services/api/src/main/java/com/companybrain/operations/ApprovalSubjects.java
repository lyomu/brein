package com.companybrain.operations;

import java.util.List;

/**
 * Things outside Operations that wait for the signed-in person's approval, for the approvals inbox and
 * the Operations landing page: purchase orders and invoices, which the business module implements. The
 * module that owns each thing decides who may approve it; this only lists them.
 */
public interface ApprovalSubjects {
  List<OperationsOverview.ApprovalItem> approvals();
}
