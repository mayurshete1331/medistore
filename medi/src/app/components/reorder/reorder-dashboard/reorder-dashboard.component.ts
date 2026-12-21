import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as XLSX from 'xlsx';
import { ReorderService } from '../../../core/services/reorder.service';
import { AuthService } from '../../../core/services/auth.service';
import { Supplier, ReorderItem, WholesalerStockItem } from '../../../core/models/supplier.model';

@Component({
  selector: 'app-reorder-dashboard',
  imports: [CommonModule, FormsModule],
  templateUrl: './reorder-dashboard.component.html',
  styleUrls: ['./reorder-dashboard.component.scss']
})
export class ReorderDashboardComponent {
  reorderService = inject(ReorderService);
  authService = inject(AuthService);

  activeReorders = this.reorderService.activeReorders;
  suppliers = this.reorderService.suppliers;
  pendingCount = this.reorderService.pendingApprovalCount;
  approvedCount = this.reorderService.approvedCount;
  totalEstimatedCost = this.reorderService.totalReorderEstimatedCost;

  selectedSupplierForBulk = signal<string>(this.suppliers()[0]?.id || '');
  toastMessage = signal<string | null>(null);

  // Amruth-style Wholesaler Stock Finder & 1-Click B2B Order
  activeTab = signal<'REORDER' | 'WHOLESALER_STOCK'>('REORDER');
  wholesalerCatalog = this.reorderService.wholesalerCatalog;
  wholesalerSearch = signal<string>('');
  selectedWholesalerFilter = signal<string>('ALL');
  uploadWholesalerId = signal<string>(this.suppliers()[0]?.id || '');
  b2bCart = signal<Record<string, number>>({});

  filteredWholesalerStock = computed<WholesalerStockItem[]>(() => {
    const query = this.wholesalerSearch().trim().toLowerCase();
    const supFilter = this.selectedWholesalerFilter();
    return this.wholesalerCatalog().filter(item => {
      if (supFilter !== 'ALL' && item.supplierId !== supFilter) return false;
      if (!query) return true;
      return (
        item.medicineName.toLowerCase().includes(query) ||
        (item.company || '').toLowerCase().includes(query) ||
        item.supplierName.toLowerCase().includes(query)
      );
    });
  });

  b2bCartGrouped = computed(() => {
    const cart = this.b2bCart();
    const catalogMap = new Map(this.wholesalerCatalog().map(i => [i.id, i]));
    const groups = new Map<string, { supplierId: string; supplierName: string; items: { item: WholesalerStockItem; orderQty: number }[]; totalPtr: number }>();

    for (const [id, qty] of Object.entries(cart)) {
      if (!qty || qty <= 0) continue;
      const item = catalogMap.get(id);
      if (!item) continue;
      if (!groups.has(item.supplierId)) {
        groups.set(item.supplierId, {
          supplierId: item.supplierId,
          supplierName: item.supplierName,
          items: [],
          totalPtr: 0
        });
      }
      const grp = groups.get(item.supplierId)!;
      grp.items.push({ item, orderQty: qty });
      grp.totalPtr += +(item.ptr * qty).toFixed(2);
    }

    return Array.from(groups.values());
  });

  b2bCartTotalCount = computed(() => {
    return Object.values(this.b2bCart()).filter(q => q > 0).length;
  });

  // Formal Purchase Order (PO) State
  showPoModal = signal<boolean>(false);
  selectedPoSupplierId = signal<string>('');
  currentPoNumber = signal<string>('PO-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000));
  currentPoDate = signal<string>(new Date().toISOString().split('T')[0]);

  storeName = computed(() => this.authService.currentUser()?.storeName || this.authService.selectedStore()?.name || 'MEDICARE PHARMACY & SUPERSTORE');
  storeAddress = computed(() => this.authService.currentUser()?.storeAddress || this.authService.selectedStore()?.address || 'Shop 4 & 5, Health Ave, Medical Sq, Mumbai - 400012');
  storeDlNumber = computed(() => this.authService.currentUser()?.storeDlNumber || this.authService.selectedStore()?.dlNumber || '20B/10928, 21B/10929');
  storeGstin = computed(() => this.authService.currentUser()?.storeGstin || this.authService.selectedStore()?.gstin || '27AABCM1122D1Z9');

  activePoSupplier = computed(() => {
    const id = this.selectedPoSupplierId();
    return this.suppliers().find(s => s.id === id) || this.suppliers()[0] || null;
  });

  poItems = computed(() => {
    const supId = this.activePoSupplier()?.id;
    if (!supId) return [];
    return this.activeReorders().filter(r => r.supplierId === supId);
  });

  poTotal = computed(() => {
    return this.poItems().reduce((acc, item) => acc + (item.customQty * item.estimatedUnitPrice), 0);
  });

  openPoModal(supId?: string): void {
    const targetId = supId || this.selectedSupplierForBulk() || this.suppliers()[0]?.id || '';
    this.selectedPoSupplierId.set(targetId);
    this.currentPoNumber.set('PO-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000));
    this.showPoModal.set(true);
  }

  closePoModal(): void {
    this.showPoModal.set(false);
  }

  printPo(): void {
    window.print();
  }

  showSupplierModal = signal<boolean>(false);
  isEditingSupplier = signal<boolean>(false);
  supplierForm = {
    id: '',
    name: '',
    contactPerson: '',
    whatsappNumber: '',
    email: '',
    phone: '',
    gstin: '',
    drugLicenseNo: '',
    address: ''
  };

  openSupplierModal(): void {
    this.startNewSupplier();
    this.showSupplierModal.set(true);
  }

  closeSupplierModal(): void {
    this.showSupplierModal.set(false);
  }

  startNewSupplier(): void {
    this.isEditingSupplier.set(false);
    this.supplierForm = {
      id: '',
      name: '',
      contactPerson: '',
      whatsappNumber: '',
      email: '',
      phone: '',
      gstin: '',
      drugLicenseNo: '',
      address: ''
    };
  }

  editSupplier(sup: Supplier): void {
    this.isEditingSupplier.set(true);
    this.supplierForm = {
      id: sup.id,
      name: sup.name,
      contactPerson: sup.contactPerson,
      whatsappNumber: sup.whatsappNumber || sup.phone,
      email: sup.email,
      phone: sup.phone,
      gstin: sup.gstin || '',
      drugLicenseNo: sup.drugLicenseNo || '',
      address: sup.address || ''
    };
  }

  saveSupplier(): void {
    if (!this.supplierForm.name.trim()) {
      alert('Distributor / Agency Name is required!');
      return;
    }
    if (!this.supplierForm.whatsappNumber.trim() && !this.supplierForm.email.trim()) {
      alert('Please provide at least a WhatsApp Number or Email ID!');
      return;
    }

    if (this.isEditingSupplier() && this.supplierForm.id) {
      this.reorderService.updateSupplierDetails(this.supplierForm.id, {
        name: this.supplierForm.name.trim(),
        contactPerson: this.supplierForm.contactPerson.trim(),
        whatsappNumber: this.supplierForm.whatsappNumber.trim(),
        phone: this.supplierForm.whatsappNumber.trim(),
        email: this.supplierForm.email.trim(),
        gstin: this.supplierForm.gstin.trim(),
        drugLicenseNo: this.supplierForm.drugLicenseNo.trim(),
        address: this.supplierForm.address.trim()
      });
      this.showToast(`✓ Updated dealer '${this.supplierForm.name}'!`);
    } else {
      this.reorderService.addSupplier({
        name: this.supplierForm.name.trim(),
        contactPerson: this.supplierForm.contactPerson.trim(),
        whatsappNumber: this.supplierForm.whatsappNumber.trim(),
        phone: this.supplierForm.whatsappNumber.trim(),
        email: this.supplierForm.email.trim(),
        gstin: this.supplierForm.gstin.trim(),
        drugLicenseNo: this.supplierForm.drugLicenseNo.trim(),
        address: this.supplierForm.address.trim()
      });
      this.showToast(`✓ Added new dealer '${this.supplierForm.name}'!`);
    }

    this.startNewSupplier();
  }

  deleteSupplier(id: string): void {
    if (confirm('Are you sure you want to remove this dealer?')) {
      this.reorderService.deleteSupplier(id);
      this.showToast('✓ Dealer removed successfully');
      if (this.supplierForm.id === id) {
        this.startNewSupplier();
      }
    }
  }

  updateQty(medId: string, qty: number): void {
    this.reorderService.updateCustomQuantity(medId, qty);
  }

  updateSupplier(medId: string, supId: string): void {
    this.reorderService.updateSupplier(medId, supId);
  }

  updateNotes(medId: string, notes: string): void {
    this.reorderService.updateNotes(medId, notes);
  }

  approveItem(medId: string): void {
    this.reorderService.approveSingleReorder(medId);
    this.showToast('✓ Order authorized by Owner!');
  }

  revokeItem(medId: string): void {
    this.reorderService.revokeApproval(medId);
  }

  approveAll(): void {
    this.reorderService.approveAllReorders();
    this.showToast('✓ All pending stock orders approved by Owner!');
  }

  dispatchWhatsApp(item: ReorderItem): void {
    const url = this.reorderService.generateWhatsAppUrl(item);
    window.open(url, '_blank');
    this.showToast(`📱 Opening WhatsApp chat for ${item.medicineName}...`);
  }

  dispatchEmail(item: ReorderItem): void {
    const url = this.reorderService.generateEmailUrl(item);
    window.location.href = url;
    this.showToast(`✉️ Opening mail client for ${item.medicineName}...`);
  }

  dispatchBulkWhatsApp(): void {
    const supId = this.selectedSupplierForBulk();
    const approvedForSupplier = this.activeReorders().filter(r => r.supplierId === supId && r.status === 'APPROVED');

    if (approvedForSupplier.length === 0) {
      alert('Please approve at least one order for the selected supplier first!');
      return;
    }

    const url = this.reorderService.generateBulkWhatsAppUrl(supId);
    window.open(url, '_blank');
    this.showToast(`📱 Opening Bulk WhatsApp Order for ${approvedForSupplier.length} items...`);
  }

  markReceived(item: ReorderItem): void {
    this.reorderService.markAsReceived(item.medicineId, item.customQty);
    this.showToast(`✓ Received and restocked ${item.customQty} packs of ${item.medicineName}!`);
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 4000);
  }

  onWholesalerCsvSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;

    const targetSupId = this.uploadWholesalerId() || this.suppliers()[0]?.id || '';
    if (!targetSupId) {
      alert('Please add at least one Dealer/Wholesaler under "Manage Dealers & Contacts" first.');
      input.value = '';
      return;
    }

    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      let text = '';
      if (isExcel && reader.result instanceof ArrayBuffer) {
        const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          alert('The uploaded Excel file has no sheets.');
          input.value = '';
          return;
        }
        text = XLSX.utils.sheet_to_csv(wb.Sheets[firstSheet]);
      } else {
        text = String(reader.result || '');
      }

      const result = this.reorderService.importWholesalerStockCsv(targetSupId, text);
      if (result.error) {
        alert(result.error);
      } else {
        this.showToast(`✓ Imported ${result.importedCount} medicines from ${file.name}!`);
      }
      input.value = '';
    };
    if (isExcel) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  }

  downloadSampleAmruthExcel(): void {
    const rows = [
      { 'Medicine Name': 'Dolo 650mg Tab', Company: 'Micro Labs', Batch: 'DL65-22', Expiry: '2027-08', 'Stock Qty': 140, PTR: 26.5, MRP: 33.6, Scheme: '10+1' },
      { 'Medicine Name': 'Azithral 500mg Tab', Company: 'Alembic', Batch: 'AZ-901', Expiry: '2027-05', 'Stock Qty': 65, PTR: 94.0, MRP: 119.0, Scheme: '5+1' },
      { 'Medicine Name': 'Pan-D Cap', Company: 'Alkem', Batch: 'PD-412', Expiry: '2027-11', 'Stock Qty': 220, PTR: 148.0, MRP: 199.0, Scheme: '10+2' },
      { 'Medicine Name': 'Telma 40mg Tab', Company: 'Glenmark', Batch: 'TLM-78', Expiry: '2027-09', 'Stock Qty': 85, PTR: 168.0, MRP: 220.0, Scheme: '' }
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Wholesaler Stock');
    XLSX.writeFile(wb, 'amruth-wholesaler-stock-sample.xlsx');
  }

  downloadSampleAmruthCsv(): void {
    const sample = [
      'Medicine Name,Company,Batch,Expiry,Stock Qty,PTR,MRP,Scheme',
      'Dolo 650mg Tab,Micro Labs,DL65-22,2027-08,140,26.50,33.60,10+1',
      'Azithral 500mg Tab,Alembic,AZ-901,2027-05,65,94.00,119.00,5+1',
      'Pan-D Cap,Alkem,PD-412,2027-11,220,148.00,199.00,10+2',
      'Telma 40mg Tab,Glenmark,TLM-78,2027-09,85,168.00,220.00,'
    ].join('\n');

    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'amruth-wholesaler-stock-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  updateB2bCartQty(itemId: string, qty: number): void {
    const cleanQty = Math.max(0, Math.floor(Number(qty) || 0));
    const next = { ...this.b2bCart() };
    if (cleanQty === 0) {
      delete next[itemId];
    } else {
      next[itemId] = cleanQty;
    }
    this.b2bCart.set(next);
  }

  sendB2bWhatsAppOrder(supplierId: string): void {
    const group = this.b2bCartGrouped().find(g => g.supplierId === supplierId);
    if (!group || group.items.length === 0) return;

    const url = this.reorderService.generateWholesalerOrderWhatsAppUrl(
      group.items,
      supplierId,
      this.storeName()
    );
    window.open(url, '_blank', 'noopener,noreferrer');
    this.showToast(`💬 Opening WhatsApp B2B order for ${group.supplierName} (${group.items.length} items)...`);
  }

  clearB2bCart(): void {
    this.b2bCart.set({});
  }

  clearSupplierCatalog(): void {
    const supId = this.selectedWholesalerFilter();
    const label = supId === 'ALL' ? 'ALL wholesalers' : 'the selected wholesaler';
    if (confirm(`Clear uploaded stock list for ${label}?`)) {
      this.reorderService.clearWholesalerStock(supId === 'ALL' ? undefined : supId);
      this.b2bCart.set({});
      this.showToast('✓ Wholesaler stock list cleared.');
    }
  }
}

