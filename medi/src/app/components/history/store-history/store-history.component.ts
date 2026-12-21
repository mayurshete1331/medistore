import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as XLSX from 'xlsx';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { BillingService } from '../../../core/services/billing.service';
import { InventoryService } from '../../../core/services/inventory.service';
import { StoreHistoryLog, StoreEventType } from '../../../core/models/store-client-history.model';
import { Invoice } from '../../../core/models/bill.model';
import { AddClientModalComponent } from '../../clients/add-client-modal/add-client-modal.component';
import { InvoiceModalComponent } from '../../billing/invoice-modal/invoice-modal.component';

@Component({
  selector: 'app-store-history',
  imports: [CommonModule, FormsModule, DatePipe, AddClientModalComponent, InvoiceModalComponent],
  templateUrl: './store-history.component.html',
  styleUrls: ['./store-history.component.scss']
})
export class StoreHistoryComponent implements OnInit {
  private api = inject(ApiService);
  readonly authService = inject(AuthService);
  readonly billingService = inject(BillingService);
  readonly inventoryService = inject(InventoryService);

  readonly activeTab = signal<'SALES_REGISTER' | 'DAY_CLOSE' | 'AUDIT_LOG' | 'SCHEDULE_H1' | 'STOCK_AND_SALES'>('SALES_REGISTER');
  readonly stockSalesCompanySearch = signal<string>('');

  // Schedule H1 Register, Write-Offs & CA/GST CSV Export
  readonly scheduleH1Rows = signal<any[]>([]);
  readonly writeOffRows = signal<any[]>([]);
  readonly previewRxPhoto = signal<string | null>(null);
  readonly isLoadingAudit = signal<boolean>(false);

  // Sales Register State
  readonly invoiceDateFilter = signal<'ALL' | 'TODAY' | 'YESTERDAY' | 'THIS_MONTH'>('TODAY');
  readonly invoiceSearchTerm = signal<string>('');
  readonly activeReprintInvoice = signal<Invoice | null>(null);

  // Day Close (Z-Report) State
  readonly dayCloseDate = signal<string>(new Date().toISOString().split('T')[0]);

  readonly historyLogs = signal<StoreHistoryLog[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly selectedFilter = signal<string>('ALL');
  readonly searchTerm = signal<string>('');

  // Add note modal state
  readonly showNoteModal = signal<boolean>(false);
  readonly showAddClientModal = signal<boolean>(false);
  readonly noteTitle = signal<string>('');
  readonly noteDescription = signal<string>('');
  readonly isSubmittingNote = signal<boolean>(false);

  get currentStore() {
    return this.authService.selectedStore();
  }

  get currentUser() {
    return this.authService.currentUser();
  }

  // Filtered list
  readonly filteredLogs = computed(() => {
    let list = this.historyLogs();
    const filter = this.selectedFilter();
    const search = this.searchTerm().trim().toLowerCase();

    if (filter !== 'ALL') {
      list = list.filter(l => l.eventType === filter);
    }

    if (search) {
      list = list.filter(l =>
        (l.title && l.title.toLowerCase().includes(search)) ||
        (l.description && l.description.toLowerCase().includes(search)) ||
        (l.performedBy && l.performedBy.toLowerCase().includes(search)) ||
        (l.referenceId && l.referenceId.toLowerCase().includes(search))
      );
    }

    return list;
  });

  // KPI counters
  readonly totalEvents = computed(() => this.historyLogs().length);
  readonly totalSales = computed(() => this.historyLogs().filter(l => l.eventType === 'SALE_BILLING').length);
  readonly totalClients = computed(() => this.historyLogs().filter(l => l.eventType === 'CUSTOMER_ADDED' || l.eventType === 'DOCTOR_ADDED').length);
  readonly totalInventory = computed(() => this.historyLogs().filter(l => l.eventType === 'INVENTORY_CHANGE').length);

  ngOnInit(): void {
    this.loadHistory();
  }

  loadAuditRegisters(): void {
    this.isLoadingAudit.set(true);
    const storeId = this.currentStore?.id || this.currentUser?.storeId || 1;
    this.api.getAuditScheduleH1Register(undefined, undefined, true).subscribe({
      next: rows => {
        this.scheduleH1Rows.set(rows || []);
        this.isLoadingAudit.set(false);
      },
      error: () => this.isLoadingAudit.set(false)
    });
    this.api.getWriteOffs(storeId).subscribe({
      next: rows => this.writeOffRows.set(rows || []),
      error: () => { }
    });
  }

  downloadCsv(type: 'SALES' | 'H1' | 'WRITEOFF'): void {
    this.api.exportAuditCsv(type).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = type === 'H1' ? 'schedule-h1-register.csv' : type === 'WRITEOFF' ? 'expiry-writeoff-log.csv' : 'gst-sales-register.csv';
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => alert('Could not export CSV. Please check backend connection.')
    });
  }

  downloadExcel(type: 'SALES' | 'H1' | 'WRITEOFF'): void {
    this.api.exportAuditCsv(type).subscribe({
      next: async (blob) => {
        const text = await blob.text();
        const wb = XLSX.read(text, { type: 'string' });
        const filename = type === 'H1'
          ? 'schedule-h1-register.xlsx'
          : type === 'WRITEOFF'
            ? 'expiry-writeoff-log.xlsx'
            : 'gst-sales-register.xlsx';
        XLSX.writeFile(wb, filename);
      },
      error: () => alert('Could not export Excel. Please check backend connection.')
    });
  }

loadHistory(): void {
  const storeId = this.currentStore?.id || '1';
  this.isLoading.set(true);

  this.api.getStoreHistory(storeId).subscribe({
    next: (logs) => {
      this.historyLogs.set(logs || []);
      this.isLoading.set(false);
    },
    error: (err) => {
      console.error('Failed to load store history', err);
      this.isLoading.set(false);
    }
  });
}

setFilter(filter: string): void {
  this.selectedFilter.set(filter);
}

getEventBadgeClass(type: StoreEventType): string {
  switch (type) {
    case 'SALE_BILLING': return 'badge-sale';
    case 'CUSTOMER_ADDED': return 'badge-customer';
    case 'DOCTOR_ADDED': return 'badge-doctor';
    case 'ORDER_RECEIVED':
    case 'ORDER_STATUS': return 'badge-order';
    case 'INVENTORY_CHANGE': return 'badge-inventory';
    case 'PURCHASE_REORDER': return 'badge-reorder';
    case 'MANUAL_NOTE': return 'badge-note';
    default: return 'badge-default';
  }
}

getEventIcon(type: StoreEventType): string {
  switch (type) {
    case 'SALE_BILLING': return '💳';
    case 'CUSTOMER_ADDED': return '👤';
    case 'DOCTOR_ADDED': return '🩺';
    case 'ORDER_RECEIVED': return '📥';
    case 'ORDER_STATUS': return '📦';
    case 'INVENTORY_CHANGE': return '📊';
    case 'PURCHASE_REORDER': return '🛒';
    case 'MANUAL_NOTE': return '📝';
    default: return '📌';
  }
}

getEventLabel(type: StoreEventType): string {
  switch (type) {
    case 'SALE_BILLING': return 'Sale Counter Bill';
    case 'CUSTOMER_ADDED': return 'Customer Registered';
    case 'DOCTOR_ADDED': return 'Doctor Registered';
    case 'ORDER_RECEIVED': return 'Order Inward';
    case 'ORDER_STATUS': return 'Order Status';
    case 'INVENTORY_CHANGE': return 'Stock Adjustment';
    case 'PURCHASE_REORDER': return 'Purchase Reorder';
    case 'MANUAL_NOTE': return 'Store Note';
    default: return 'Store Activity';
  }
}

openNoteModal(): void {
  this.noteTitle.set('');
  this.noteDescription.set('');
  this.showNoteModal.set(true);
}

closeNoteModal(): void {
  this.showNoteModal.set(false);
}

submitNote(): void {
  if(!this.noteTitle().trim() || !this.noteDescription().trim()) return;

  const storeId = this.currentStore?.id || '1';
  this.isSubmittingNote.set(true);

  const payload = {
    title: this.noteTitle().trim(),
    description: this.noteDescription().trim(),
    performedBy: this.currentUser?.name || 'Store Owner',
    eventType: 'MANUAL_NOTE'
  };

  this.api.addStoreHistoryNote(storeId, payload).subscribe({
    next: () => {
      this.isSubmittingNote.set(false);
      this.closeNoteModal();
      this.loadHistory();
  },
    error: (err) => {
      console.error('Failed to save store note', err);
      this.isSubmittingNote.set(false);
    }
    });
  }

openAddClientModal(): void {
  this.showAddClientModal.set(true);
}

onClientAdded(): void {
  this.loadHistory();
}

  // ==========================================
  // Sales Invoices Register Computations
  // ==========================================
  readonly filteredInvoices = computed(() => {
  let list = this.billingService.invoices();
  const dateFilter = this.invoiceDateFilter();
  const search = this.invoiceSearchTerm().trim().toLowerCase();
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yestStr = yesterday.toISOString().split('T')[0];

  const thisMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  if (dateFilter === 'TODAY') {
    list = list.filter(i => (i.timestamp || '').startsWith(todayStr));
  } else if (dateFilter === 'YESTERDAY') {
    list = list.filter(i => (i.timestamp || '').startsWith(yestStr));
  } else if (dateFilter === 'THIS_MONTH') {
    list = list.filter(i => (i.timestamp || '').startsWith(thisMonthStr));
  }

  if (search) {
    list = list.filter(i =>
      (i.invoiceNumber && i.invoiceNumber.toLowerCase().includes(search)) ||
      (i.customer?.name && i.customer.name.toLowerCase().includes(search)) ||
      (i.customer?.phone && i.customer.phone.toLowerCase().includes(search)) ||
      (i.customer?.doctorName && i.customer.doctorName.toLowerCase().includes(search))
    );
  }

  return list;
});

  readonly filteredTotal = computed(() => {
  return this.filteredInvoices().reduce((s, i) => s + (i.grandTotal || 0), 0);
});

  // ==========================================
  // Day-Close (Z-Report) Computations
  // ==========================================
  readonly dayCloseTally = computed(() => {
  const targetDate = this.dayCloseDate();
  const dayInvoices = this.billingService.invoices().filter(i => (i.timestamp || '').startsWith(targetDate));

  let cashSales = 0;
  let upiSales = 0;
  let khataCredit = 0;
  let totalTax = 0;
  let totalRefunds = 0;
  let totalGrossProfit = 0;
  let scheduleHCount = 0;

  for (const inv of dayInvoices) {
    const gTotal = inv.grandTotal || 0;
    totalTax += inv.totalTax || 0;
    totalGrossProfit += inv.grossProfit || 0;
    if (inv.hasScheduleH) scheduleHCount++;
    if (inv.isReturned) totalRefunds += inv.returnAmount || 0;

    if (inv.paymentMode === 'CASH') cashSales += gTotal;
    else if (inv.paymentMode === 'UPI') upiSales += gTotal;
    else if (inv.paymentMode === 'KHATA') khataCredit += gTotal;
    else cashSales += gTotal;
  }

  const totalRevenue = cashSales + upiSales + khataCredit;
  const netCashInDrawer = +(cashSales - totalRefunds).toFixed(2);

  return {
    billCount: dayInvoices.length,
    totalRevenue: +totalRevenue.toFixed(2),
    cashSales: +cashSales.toFixed(2),
    upiSales: +upiSales.toFixed(2),
    khataCredit: +khataCredit.toFixed(2),
    totalTax: +totalTax.toFixed(2),
    totalRefunds: +totalRefunds.toFixed(2),
    netCashInDrawer,
    totalGrossProfit: +totalGrossProfit.toFixed(2),
    scheduleHCount
  };
});

reprintInvoice(inv: Invoice): void {
  this.activeReprintInvoice.set(inv);
}

printDayCloseReport(): void {
  window.print();
}

readonly companyStockSalesRows = computed(() => {
  const q = this.stockSalesCompanySearch().trim().toLowerCase();
  const meds = this.inventoryService.medicines();
  const invs = this.billingService.invoices();

  const map = new Map<string, {
    company: string;
    skuCount: number;
    closingPacks: number;
    soldQty: number;
    salesValue: number;
    closingPtrValue: number;
    closingMrpValue: number;
  }>();

  const getOrCreate = (companyRaw: string) => {
    const company = (companyRaw || 'General / Other').trim() || 'General / Other';
    const key = company.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        company,
        skuCount: 0,
        closingPacks: 0,
        soldQty: 0,
        salesValue: 0,
        closingPtrValue: 0,
        closingMrpValue: 0
      });
    }
    return map.get(key)!;
  };

  for (const med of meds) {
    const row = getOrCreate(med.manufacturer);
    row.skuCount += 1;
    row.closingPacks += med.totalStockPacks || 0;
    for (const b of (med.batches || [])) {
      const packs = b.stockPacks || 0;
      row.closingPtrValue += packs * (b.purchasePrice || 0);
      row.closingMrpValue += packs * (b.mrp || 0);
    }
  }

  for (const inv of invs) {
    if (inv.isReturned) continue;
    for (const item of (inv.items || [])) {
      const row = getOrCreate(item.medicine?.manufacturer || 'General / Other');
      row.soldQty += (item.quantity || 0) + (item.freeQuantity || 0);
      row.salesValue += item.total || 0;
    }
  }

  return Array.from(map.values())
    .map(r => ({
      ...r,
      salesValue: +r.salesValue.toFixed(2),
      closingPtrValue: +r.closingPtrValue.toFixed(2),
      closingMrpValue: +r.closingMrpValue.toFixed(2)
    }))
    .filter(r => !q || r.company.toLowerCase().includes(q))
    .sort((a, b) => b.closingPtrValue - a.closingPtrValue);
});

exportStockAndSalesCsv(): void {
  const rows = this.companyStockSalesRows();
  const header = 'Company/Manufacturer,Products,Closing Stock (Packs),Sold Qty (Packs+Free),Sales Value (INR),Closing Value PTR (INR),Closing Value MRP (INR)';
  const lines = rows.map(r =>
    `"${r.company.replace(/"/g, '""')}",${r.skuCount},${r.closingPacks},${r.soldQty},${r.salesValue.toFixed(2)},${r.closingPtrValue.toFixed(2)},${r.closingMrpValue.toFixed(2)}`
  );
  const csv = [header, ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stock-and-sales-statement-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

exportStockAndSalesExcel(): void {
  const rows = this.companyStockSalesRows().map(r => ({
    'Company / Manufacturer': r.company,
    Products: r.skuCount,
    'Closing Stock (Packs)': r.closingPacks,
    'Sold Qty (Packs+Free)': r.soldQty,
    'Sales Value (INR)': r.salesValue,
    'Closing Value PTR (INR)': r.closingPtrValue,
    'Closing Value MRP (INR)': r.closingMrpValue
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stock & Sales');
  XLSX.writeFile(wb, `stock-and-sales-statement-${new Date().toISOString().split('T')[0]}.xlsx`);
}
}
