# Trovox

A browser-based ERP prototype for products, warehouse stock, invoices,
receipts, quotations, credit notes, accounts, and utilities.

The footer contains an expandable About Us section and the application version; update the version in `index.html` for each release.

> **Local-only limitation:** this is a prototype, not a production accounting or identity
> system. On first use, create a username and password; the password is stored as a salted
> PBKDF2 hash in this browser, and signing in is limited to this browser profile. There is
> no authentication server: someone with access to browser developer tools or the profile
> can bypass the sign-in and read local data. Application data is not encrypted or
> synchronized. Signing in persists across reloads, history navigation and new tabs in this browser
> until you choose Log Out, which ends the session everywhere but does not erase or secure
> data. Existing users may need to sign in once after this update. Clearing browser data
> removes the local account and application data. Do not enter
> real customer or financial data.

## Local administrator login

On **Profile**, choose **Edit Profile**, then **Change administrator login** and enter the current password
and the new username and password. Changes apply only to this browser profile; existing
open sessions are not signed out. The local sign-in is not a security boundary.

## Local warehouse keeper

An administrator can create additional accounts and assign the Administrator or Warehouse
Keeper role under **Profile > Edit Profile**. The original warehouse keeper login can also
be created or replaced there. Newly created staff logins receive an empty, separate local
demo database; existing logins retain their existing shared database. Each database is
local to this browser and is not shared between devices. Backups cover only the currently
signed-in account's business data. Staff passwords remain hashed; leave the password fields
blank when editing an account to keep its existing password. Sign out and sign in with the warehouse credentials to use the restricted
interface. It opens Warehouse, allows stock movements through the movement form, and
provides a searchable, read-only product grid without costs or prices. Other pages and
financial summaries are hidden in that interface. Each login has its own profile name
and photo. Administrators can remove staff accounts, except the original administrator
and their own signed-in account. Removing an account does not delete its locally stored
profile or demo database; a newly created warehouse login starts with a separate profile and database. Profile details
are not part of backups.

This is a convenience restriction, **not a security boundary**: anyone with access to
the browser profile or developer tools can read or change the complete local database,
session, and account data. A replaced login does not revoke already open sessions. Real
financial confidentiality requires server-side authentication and authorization.

## Run locally

The project has no build step or package installation. Serve the repository root with Python:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

Use an HTTP server rather than opening `index.html` directly: the language dictionaries
are loaded using fetch, which browsers commonly block for local files.

On mobile screens, the header shows the Trovox brand beside the menu button. Use the
menu button to toggle the sidebar. Select a page,
tap outside the menu, or press Escape to close it.

## Languages

Use the language selector on the Dashboard to switch the interface
immediately. The choice is saved in this browser. User-entered names and other data are
not translated. The interface supports these 50 language codes:

`en zh hi es fr ar bn pt ru ur id de ja mr sw tr ta vi ko fa ha jv it gu th pl uk ml kn my or pa ps su ro uz ig yo nl ms am ne si km so hu az el cs he`

Translations are machine-generated and have not been professionally reviewed; they may
be inaccurate, including financial terms. Some text may fall back to English. Check
important information against English.
The interface uses the bundled MIT-licensed i18next 25.8.18 library.

## Customers

New customer IDs are generated sequentially starting at `CUS-1001`; existing IDs remain
unchanged. Deleted IDs are not reused, and the next number is included in backups.
Customer records can include a location,
wholesale or retail type, credit limit, and credit permission. Deletion requires
confirmation and is blocked for customers with linked invoices, quotations, credit
notes, or receipts so their history remains accessible.

## Information and support

The sign-in screen and sidebar below Log Out link to the Privacy Policy, Terms of Service,
support guide, and white paper in `docs/`. The policy and terms are drafts: the operator
must supply its identity, contact, jurisdiction, and any deployment-specific disclosures,
and obtain legal review before treating them as published legal terms. The documents
currently appear in English.

## Dashboard and annual archives

Select a dashboard figure to inspect its contributing records. Net profit (estimated) is
paid sales excluding tax, less credit notes, cost of goods sold, and expenses. Net Sales
is paid sales excluding tax, less credit notes. The monthly chart and its table view
use invoice, sale receipt, credit-note, and expense dates:
sales are paid invoice totals excluding tax plus cash sale receipts, less credit notes;
estimated profit also subtracts item cost and expenses. An invoice settled by linked
payments becomes Paid and is included using its invoice date. Unlinked account payments
and credit sale receipts do not change these figures or invoice status.
Numbers are estimates, not an accounting ledger.

The header provides access to the signed-in user's local profile; select the
avatar again or save the profile to return to the previous page. Overview also shows
language selection and a welcome message using the profile name or signed-in username. The notification
bell shows current low-stock products (at or below their reorder level) and overdue
sent invoices with a balance due and a due date before today (UTC). Clicking the bell clears the unread badge while
keeping active alerts available as links. Alerts become unread again if their condition
resolves and later recurs; acknowledgement persists across reloads in this browser. Alerts
update when data is saved in this tab and link to the relevant page. They are local to this browser, not background or cross-device
notifications; changes in another tab require a reload. The sales, profit
and cost KPI values are all-time totals unless a month is selected; their sparklines show
monthly activity in the current year through the current month. Stock value is always current.
Expenses remain accessible below the cards. Use the chart/table toggle to switch views; the
year selector also controls the archive snapshot shown.

Select a month in the table view to expand its invoices inline and filter the financial
figures; select it again to collapse and clear the filter. Selecting an archive breakdown also
filters the figures, their details, and invoices to that month. The matching invoices appear on Overview and the
Invoices page. Clear the filter on either page to return to all records. Filtering uses live
records, even when the archive chart shows an older snapshot; stock value is not historical.

Choose a completed year to save a fixed snapshot of its monthly and daily sales and profit
figures. Expand an archived year in the comparison table to see its months, then expand
a month to see every day. Older snapshots contain only monthly figures; refresh one to
capture daily figures from the current records. Archived snapshots are shown in the chart
when selected. Later changes to transactions do not alter a snapshot unless **Refresh
archive** is explicitly confirmed. Archiving does not remove transactions. Archives are
stored with the database in this browser and included in Utilities backups; clearing
browser data without a backup loses them. New dashboard labels fall back to English
until translated.

## Repository layout

- `index.html` - application shell
- `css/style.css` - application styles and responsive layout
- `css/print.css` - print and PDF styles
- `js/storage.js` - sample data, persistence, and shared helpers
- `js/auth.js` - local account setup and sign-in
- `js/products.js` - product CRUD
- `js/warehouse.js` - stock movements and warehouse overview
- `js/invoices.js` - invoice creation and management
- `js/receipts.js` - standalone receipt entry and history
- `js/quotations.js` - quotation management
- `js/creditnotes.js` - credit note management
- `js/accounts.js` - customer accounts
- `js/utilities.js` - expense tracking
- `js/pdf.js` - printable document rendering
- `js/enhancements.js` - theme, export/import, and shared UI helpers
- `js/app.js` - navigation and dashboard
- `js/i18n.js` and `locales/` - language selection and translation dictionaries
- `tests/storage.test.cjs` - backup validation, inventory, and accounting tests

Invoices in `Draft` status do not change stock. Saving an invoice as `Sent` or `Paid`
deducts stock and records a signed movement; insufficient stock is rejected. Customer
balances are described under Customer accounts. The dashboard counts paid invoices and cash sale receipts,
excluding invoice tax, subtracts credit notes, and estimates profit after item cost and expenses; it is not a
substitute for a formal accounting ledger.

Credit notes support editable standalone lines or lines copied from a sent or paid invoice.
Linked notes use the original prices, discount and tax, and cannot credit more than the
remaining invoiced quantities or value. Credit notes do not change product stock. As before,
their full amount reduces customer balances and the dashboard's estimated sales.

Invoice creation supports multiple product lines, selectable USD/EUR/GBP/AED/CAD/AUD/JPY/CNY/INR/LBP/SYP currencies, and standard pricing. Line win is
the difference between selling price and cost times quantity; win percentage is win divided
by the line sales total (before invoice-level discount and tax). A zero-sales line has no
win percentage. Discount and tax are percentages, applied in that order, with each amount
rounded to cents. Invoice lines do not use product barcodes, pack details, or additional
price tiers; All Quant shows the product's current stock in the single inventory pool.

Products support an optional barcode, pack size, and carton cost. Entering a valid pack
size and carton cost calculates cost per piece rounded to the nearest cent; changing
either recalculates it and the margins. Cost per piece can also be edited manually.
Existing costs are retained until pack size or carton cost is changed. Existing pack
types are retained in backups but are no longer editable. Retail Price is
the price per piece and becomes the default price for future invoice lines after a product
is saved. On narrow screens, scroll the pricing row horizontally to reach Prices A, B and C.
Saved changes appear in the current view and in other views when opened; previously
recorded sales retain their original price and cost snapshots.
For older products without a retail price, the form initially uses their existing
standard price. Entering the number of pieces per carton displays the
carton price as retail price multiplied by pack size; this display does not change stock,
cost, or invoice quantities. Piece margin uses cost per piece and retail price per piece;
carton margin uses cost per carton (box cost) and the calculated carton price. Margin is
(selling price minus cost) divided by selling price, and is unavailable for zero selling
price. Stock movements are recorded in pieces, not cartons. Products may optionally have
a supplier name, with customer names offered as suggestions. Supplier names are independent
text, not links to customer records. Existing customer-linked products display that customer's
name as the supplier until saved, at which point the customer link is removed. Leaving reorder
level blank disables reorder alerts for that product. Existing categories, descriptions, and additional price tiers
remain in backups even though they are no longer editable in the product form. The camera
scanner requires HTTPS (or localhost) and camera permission; barcodes can also be entered
manually. On the Products page, search by name, SKU, category, or barcode; the scanner
fills the search field and filters the list. In the product form, entering or scanning
an exact barcode shows matching existing products; opening a match requires confirmation
before replacing the current form. Existing SKUs remain searchable and are retained in
backups, but new products do not require one. Accounts can be filtered by customer name. Right-click a customer row or use its Actions
button to view a statement or open a new invoice, a return sale, or the payment receipts page. The invoice and
return-sale forms start with that customer selected; receipts require choosing an invoice.
Existing product categories remain searchable. Products also store optional Price A,
Price B, and Price C alongside cost and Retail Price. New products start with zero stock; use
Warehouse stock movements to record inventory.
Customer records can also store a type, optional credit limit, and credit permission;
sent invoices require credit permission and a limit, and cannot push the customer's
balance above that limit. Draft and paid invoices do not add unpaid credit exposure.
Existing customers must be configured before receiving sent invoices. Existing customer
email addresses are retained and can still be edited; email can also be added during registration.
Customer IDs are assigned automatically. The name field suggests existing customers;
opening a match replaces the current form after confirmation. Business details may include
an optional Commercial Broadcast and Financial Number. These settings are included in backups.
Each business field has an inline scan icon for a photo of a single printed value using local OCR;
review the editable result before saving. The image is not uploaded or saved. The OCR engine
and English model require an internet connection for their first download.
The customer Daily statement includes a print icon beside its close button; printing opens
the browser's print dialog and includes only the statement.
Scanning is performed locally using the browser's `BarcodeDetector` or the
bundled Apache-2.0-licensed ZXing library (`@zxing/library` 0.23.0).

Products track separate Store and Warehouse quantities as well as a combined total.
Existing stock is migrated to its assigned location, or Store when no location was assigned.
Product catalogue and Warehouse are available directly from the sidebar. Stock receipts choose a receiving location,
sales and invoices choose a source location per line, and transfers move stock between
locations without changing the product's total count. Inventory movements retain the
product ID and location details in backups. In Warehouse, a stock movement can contain
multiple products under one Stock in, Stock out, or Transfer record. Type a name,
SKU, category, or barcode to see matching products, or use the scanner in the search
field to add products; quantities are in
pieces. All lines share the selected date and location (and destination for transfers), and the
entire movement is rejected if any line is invalid or exceeds available stock. Existing
single-product movements remain visible and compatible with backups.
Search fields throughout the app include a clear button that resets their filter.

Data is stored in the browser's localStorage. The Expenses page provides icon-only controls
to export a full JSON business backup and restore one after confirmation; restoring replaces
all business data. The export includes all dates, not only the current day. Expenses are
grouped by month; expand a month and then a day to see its records.
End of Day shows a readable report and can print it or save a snapshot locally. Choose a date
or a saved report to view it; refresh from current data to recalculate it, and save again to
replace that date's snapshot. Counted cash is optional and is saved with the report. JSON
backups are exported separately from Expenses and include saved reports and other business data,
but exclude staff logins, profiles, photos and local chat.
Purchases has its own page above Product catalogue. Its optional invoice-number scan icon reads
an image locally and can prefill the editable invoice number and date without overwriting
manually entered values. The optional supplier field accepts a name or an existing product
supplier suggestion. Review the result and enter product lines manually. The OCR
engine and English model are downloaded on first use; the invoice image is not uploaded.
OCR requires an internet connection for the initial download.
Purchase invoices contain an invoice number and multiple product lines. Quantity is in
packs, unit price is per pack, and stock increases by quantity multiplied by pack size
in pieces. The receiving location button switches between Store and Warehouse; the date
is at the end of the form. Each line shows its product barcode; type or scan a barcode and press Enter or
Tab to select a uniquely matching product, or use the camera icon inside that line's barcode
field. Unknown or ambiguous barcodes must be corrected
before saving. Press Enter in a purchase field to add a line, and use Tab to move through
fields and actions. Purchases remain separate from operating expenses in profit calculations.
The Cash Sales POS has one field for product name, SKU, category, or barcode. Select a
search result, use Add or Enter for a unique match, or scan a barcode with the camera.
Invoice and credit note forms use the same search and scanner above their item tables.
Focus an item row to select it; barcode scans or product search selections populate that
row, and Add item creates a new row. Exact barcode input is applied automatically;
press Enter when one barcode is a prefix of another. Credit notes linked to an invoice
use its remaining lines instead of catalogue search. Select an invoice directly to link it,
or choose No invoice to keep its lines as editable standalone items. Standalone credit notes
also allow manual descriptions. The invoice and credit note Print buttons validate and print
the current document without saving it; use Save to record it. Draft invoices can be edited
and then saved as drafts or issued. Credit notes offer Save draft; drafts can be edited and
do not affect stock, balances, reports, or available credit quantities until saved as issued.
Invoice rows provide View and Print actions; credit note rows provide Print and, when item
details exist, View. Printing saved credit notes preserves the recorded total, including
rounding allocated across partial credits; older notes without item details print their
available information.
Camera scanning requires HTTPS (or localhost), a supported browser, and camera permission.
Enter reapplies live searches; in a numeric item field, it adds a line after validating
the current invoice, credit note, or purchase item. In Cash Sales, Enter in the product
search adds a unique match.
Transaction forms require an explicit click on their save or record button; Enter does
not save a transaction. Multiline fields keep their normal behavior.
Products must exist in the catalogue and have available stock; quantities already in the
cart are taken into account per location, and stock is checked again on saving.
The cart total updates as items and quantities change. Cash,
Visa and Crypto sales can be recorded without a customer account; credit sales require an existing
customer with credit permission and enough remaining credit. Saving assigns a receipt
number and an exact UTC creation timestamp, deducts stock, and adds the sale to the Cash Sales log.
The date is UTC. Sales and returns receive an automatically generated CS-prefixed invoice
number. An optional reference to another invoice can still be entered; neither number links
or settles an invoice. Earlier manually entered invoice references remain in existing receipts.
Quick payment choices apply to both
sales and returns. Visa can record the card's last four digits, and Crypto can record an address;
both are optional and included in receipts and backups. Never enter full card numbers or security
codes. Payment or refund must be completed separately. Sales with a customer
are also recorded in that customer's ledger; non-credit sales are paid in full. Save and Print
opens the browser print dialog after saving; select Skip printing to save without printing.
Use the header selector for a separate Return Sale. Returns are unlinked: verify the
customer, refund method and editable price (initially the current catalogue price); no
original sale or return limit is checked. Returned quantities are added to the selected
location, even if the product is out of stock. The negative total and receipt represent
the refund or credit, but do not transfer funds. Cash refunds reduce the expected drawer
balance, while Visa/Crypto refunds must be processed separately; a credit return requires
a customer and reduces their balance. The dashboard estimates returned item cost using
the current catalogue cost, not the original sale cost. Switching modes clears the cart
after confirmation.
Use Print in the log to reprint a compact receipt, or WhatsApp / Email to share its full details. Sharing opens
the selected external service or mail application and sends data only when the user confirms
there. The page also retains **Record account payment** for paying an existing balance.
Its compact receipt form can save and directly print the payment after saving.
These legacy unlinked payments require a typed signature, which is not verified, and do not
change invoice status.

Under Sales, **Receipts** searches unpaid, sent invoices by number or customer as you type.
The next receipt number is shown beside the invoice search and assigned automatically.
Search and select a customer by name or account ID in the customer field.
If another receipt changes the next number while the form is open, review the updated number
and save again.
Choose a matching result, or enter the exact invoice number to populate its customer account.
The invoice result displays its customer, date, and total; the customer account is selected
automatically. Invoice tax is already included in the total. The amount payable accounts for linked payments and
return sales, and the balance updates as the payment is entered.
If the invoice is not found, enter its number and select a customer to record an unlinked
account payment. This credits that customer's account but does not reduce or settle any
invoice; the receipt and printout identify it as unlinked. Existing invoices that are not
available for payment cannot be entered as manual payments. To avoid a duplicate credit,
check unlinked account payments before recording a later payment against the invoice.
If the entered number partially matches existing invoices, choose a result or explicitly
confirm that the entered number is an unlinked payment.
The payment section offers Cash, Card, Check, Bank transfer, and Crypto methods.
Crypto requires a wallet ID and network; Check requires the bank name and check number. Bank and check
references are optional for bank transfers; Card accepts only optional last four digits.
Do not enter full card numbers or security codes. Notes and an authorized person's typed
name in the Authorized Online Signature field are recorded; the typed signature is not verified. Payment processing occurs separately
from this local record.
Payments cannot exceed the remaining invoice balance; fully settled invoices become Paid.
The receipt shows whether each payment leaves a partial balance or fully settles the invoice.
Checks and bank transfers can include an optional JPEG, PNG, or WebP image up to 1 MB.
These images are stored unencrypted in browser storage, included in backups, and can be
downloaded from the receipt log; they are not included in printouts or shared messages.
Browser storage is limited, so saving may fail if there is not enough space.
Legacy unlinked account payments are not allocated to invoices, so check the customer's
account before recording another payment. Existing unlinked payment receipts also appear
in the Receipts log. Save and print / PDF saves first and opens the browser print dialog;
choose its PDF destination to save a PDF. Existing receipts can also be printed or saved
as PDF from the log. Printed receipts and WhatsApp/email drafts include entered payment
details and notes. Sharing opens the external app and requires confirmation.
Receipt data is stored locally and included in backups.
End of Day shows linked invoice payments and new unlinked account payments on their payment dates;
only cash payments affect expected cash.

Each account's profile details and avatar photo are stored separately in this browser's localStorage,
not in the Utilities backup. They are not synchronized across devices and can be lost when
browser data is cleared. The dashboard greeting uses the saved profile name, falling back
to the login username. Click the avatar to choose an image supported by your browser, then
save the profile to keep it. Large images may exceed browser storage limits.

The Profile page also includes a local-only demo chat. New staff demo environments have
separate chats; existing shared environments retain their chat. Messages remain in this browser;
they are not sent to other people or devices, authenticated, encrypted, or included in
Utilities backups. New chat labels fall back to English until translated. Do not enter
confidential information.

Run the focused data validation and accounting tests with:

```bash
node --test tests/storage.test.cjs
```

## Customer accounts

Customers have a name, phone, and optional email. Each account shows Debit, Credit,
Amount paid, and Remaining balance, calculated from records rather than stored. Sent or
paid invoices debit the account on the invoice date; sale receipts debit it, while cash
sale receipts, account payments, paid invoices and credit notes also credit it. Linked
invoice payments replace the implicit Paid-invoice credit to avoid double counting.
Drafts are ignored. Legacy unlinked payments remain independent of invoices.
The Statement button shows a
day-by-day running balance. Records are matched by customer name, and recording an invoice
for a new name creates the customer; credit sales and account payments require an existing account. New interface text falls back to English
until translated.
