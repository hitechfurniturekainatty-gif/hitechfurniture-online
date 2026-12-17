# Creditor custom work: release check

Use the existing Supplier Orders area. Imported Busy creditor names still appear, and locally added names and phone numbers survive Busy imports. Neither creating a creditor nor assigning a custom job creates a Worker or changes accounting balances. Existing Worker jobs are not converted.

## Workflow
1. Supplier Orders → By creditor → Add creditor. Existing names are matched without case or whitespace differences.
2. In Supplier Orders, open Not ordered yet and use Order from on the customer item, or open Assign Creditor directly in the confirmed customer order. Select an existing creditor or use Add creditor followed by Save creditor to create and select one in the same dialog. Select undelivered custom lines, set the ready date, and use Save assignment. The customer item moves to Waiting under the chosen creditor.
3. Supplier Orders → By creditor: update Given, In work, or Ready at creditor and follow-up dates. Use Received only after the piece physically arrives; the item appears as Arrived on Order Board and becomes ready in Warehouse. Existing photo and dispatch checks still apply.
4. Under By creditor, use Waiting orders or Overdue for the existing due-date list. Order PDF opens a separate slip for each creditor and customer quotation. Preview the slip, check the images for any printed phone numbers or prices, then download or share PDF or JPG. Customer phone, rate, tax, amounts, and totals fields are excluded.
5. Warehouse shows the full quotation in Waiting until every outstanding line is ready. After the final receipt it moves to Ready to Ship, not In Transit or Delivered. Staff still dispatch the full order manually.
6. The delivery day saved under Arrived is shown against the received item on Order Board. It does not replace the promised date on the customer quotation or dispatch automatically.

Under By creditor → Manage creditors, paste one supplier name per line. Existing and removed names are not imported again. Remove blocks new orders, preserves existing orders, and can be reversed with Restore.

## Rollout
Apply the Supabase migrations in timestamp order in staging before publishing the frontend. Verify the confirmed-order-to-receipt flow using a test order and prove stock-labelled custom lines do not appear warehouse-ready before receipt. Verify older Worker records still work and a non-office account cannot change creditor contacts. Apply the verified migrations on production before merging and publishing the frontend. No conversion or deletion of legacy Worker records is required.
