# Creditor custom work: release check

Use the existing Supplier Orders area. Imported Busy creditor names still appear, and locally added names and phone numbers survive Busy imports. Neither creating a creditor nor assigning a custom job creates a Worker or changes accounting balances. Existing Worker jobs are not converted.

## Workflow
1. Supplier Orders → By creditor → Add creditor. Existing names are matched without case or whitespace differences.
2. In a confirmed customer order, open Assign Creditor. Select an existing creditor or use Add creditor followed by Save creditor to create and select one in the same dialog. Select undelivered custom lines, set the ready date, and use Save assignment. Generating and sharing a job file is optional.
3. Supplier Orders → By creditor: update Given, In work, or Ready at creditor and follow-up dates. Use Received only after the piece physically arrives; the item appears as Arrived on Order Board and becomes ready in Warehouse. Existing photo and dispatch checks still apply.
4. The delivery day saved under Arrived is shown against the received item on Order Board. It does not replace the promised date on the customer quotation or dispatch automatically.

## Rollout
Apply the two new Supabase migrations in timestamp order in staging before publishing the frontend. Verify the confirmed-order-to-receipt flow using a test order and prove stock-labelled custom lines do not appear warehouse-ready before receipt. Verify older Worker records still work and a non-office account cannot change creditor contacts. Apply the verified migrations on production before merging and publishing the frontend. No conversion or deletion of legacy Worker records is required.
