import { Injectable, signal, computed, inject } from '@angular/core';
import { InventoryService } from './inventory.service';
import { Supplier, ReorderItem, PurchaseOrder, WholesalerStockItem } from '../models/supplier.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root'
})
export class ReorderService {
  private readonly SUPPLIER_STORAGE = 'medi_suppliers_v1';
  private readonly REORDER_STORAGE = 'medi_reorders_v1';
  private readonly WHOLESALER_CATALOG_STORAGE = 'medi_wholesaler_catalog_v1';

  private inventoryService = inject(InventoryService);
  private api = inject(ApiService);

  readonly suppliers = signal<Supplier[]>(this.loadSuppliers());
  readonly customReorderOverrides = signal<Record<string, { customQty: number; supplierId: string; notes: string; approved: boolean }>>(this.loadOverrides());
  readonly wholesalerCatalog = signal<WholesalerStockItem[]>(this.loadWholesalerCatalog());

  constructor() {
    this.syncSuppliersFromBackend();
  }

  syncSuppliersFromBackend(): void {
    this.api.getSuppliers().subscribe({
      next: (backendSups) => {
        if (backendSups && backendSups.length > 0) {
          const mapped: Supplier[] = backendSups.map((s: any) => ({
            id: String(s.id),
            name: s.name,
            contactPerson: s.contactPerson || s.name,
            phone: s.phone || '',
            whatsappNumber: s.whatsappNumber || s.phone || '',
            email: s.email || '',
            drugLicenseNo: s.drugLicenseNo || s.dlNumber || 'MH-MZ4-20B-10928',
            dlNumber: s.dlNumber || s.drugLicenseNo || 'MH-MZ4-20B-10928',
            address: s.address || 'Industrial Estate, Mumbai',
            gstin: s.gstin || '27AABCS1234F1Z5',
            paymentTerms: s.paymentTerms || '30 Days Credit',
            rating: Number(s.rating) || 4.5,
            leadTimeDays: Number(s.leadTimeDays) || 2
          }));
          this.suppliers.set(mapped);
        }
      },
      error: () => {}
    });
  }

  // Compute all reorder items by looking at low-stock medicines
  readonly activeReorders = computed<ReorderItem[]>(() => {
    const lowStockMeds = this.inventoryService.lowStockMedicines();
    const suppliersList = this.suppliers();
    const defaultSupplier = suppliersList[0] || { id: 'sup-1', name: 'Default Supplier' };
    const overrides = this.customReorderOverrides();

    return lowStockMeds.map(med => {
      const override = overrides[med.id];
      const suggestedQty = Math.max(med.defaultReorderQty, (med.reorderLevel * 2) - med.totalStockPacks);
      const customQty = override ? override.customQty : suggestedQty;
      const supplierId = override ? override.supplierId : defaultSupplier.id;
      const selectedSupplier = suppliersList.find(s => s.id === supplierId) || defaultSupplier;

      // Estimate cost from latest batch purchase price
      const unitCost = med.batches.length > 0 ? med.batches[0].purchasePrice : 100;
      const totalCost = +(unitCost * customQty).toFixed(2);

      return {
        medicineId: med.id,
        medicineName: med.brandName,
        genericName: med.genericName,
        packaging: med.packaging,
        currentStockPacks: med.totalStockPacks,
        reorderLevel: med.reorderLevel,
        suggestedQty,
        customQty,
        estimatedUnitPrice: unitCost,
        totalCost,
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        status: override?.approved ? 'APPROVED' : 'PENDING_APPROVAL',
        customNotes: override?.notes || ''
      };
    });
  });

  readonly pendingApprovalCount = computed(() => {
    return this.activeReorders().filter(r => r.status === 'PENDING_APPROVAL').length;
  });

  readonly approvedCount = computed(() => {
    return this.activeReorders().filter(r => r.status === 'APPROVED').length;
  });

  readonly totalReorderEstimatedCost = computed(() => {
    return this.activeReorders().reduce((sum, r) => sum + r.totalCost, 0);
  });

  private loadSuppliers(): Supplier[] {
    try {
      const saved = localStorage.getItem(this.SUPPLIER_STORAGE);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to load suppliers', e);
    }
    return [];
  }

  saveSuppliers(suppliersList: Supplier[]): void {
    this.suppliers.set(suppliersList);
    try {
      localStorage.setItem(this.SUPPLIER_STORAGE, JSON.stringify(suppliersList));
    } catch (e) {
      console.error('Failed to save suppliers to localStorage', e);
    }
  }

  addSupplier(data: { name: string; contactPerson: string; phone: string; whatsappNumber: string; email: string; gstin?: string; drugLicenseNo?: string; address?: string }): void {
    const newSupplier: Supplier = {
      id: 'sup-' + Date.now(),
      name: data.name,
      contactPerson: data.contactPerson || data.name,
      phone: data.phone || data.whatsappNumber,
      whatsappNumber: data.whatsappNumber || data.phone,
      email: data.email,
      gstin: data.gstin || '27AABCM1122D1Z9',
      drugLicenseNo: data.drugLicenseNo || 'MH-MZ4-20B-10928',
      address: data.address || 'Local Distributor Market',
      rating: 4.8,
      leadTimeDays: 1
    };

    const updated = [...this.suppliers(), newSupplier];
    this.saveSuppliers(updated);

    this.api.addSupplier(newSupplier).subscribe({
      next: (saved) => {
        if (saved && saved.id) {
          const mapped = this.suppliers().map(s => s.id === newSupplier.id ? { ...s, id: String(saved.id) } : s);
          this.saveSuppliers(mapped);
        }
      },
      error: () => {}
    });
  }

  updateSupplierDetails(id: string, data: Partial<Supplier>): void {
    const updated = this.suppliers().map(s => s.id === id ? { ...s, ...data } : s);
    this.saveSuppliers(updated);

    const target = updated.find(s => s.id === id);
    if (target) {
      this.api.updateSupplier(id, target).subscribe({
        error: () => {}
      });
    }
  }

  deleteSupplier(id: string): void {
    const updated = this.suppliers().filter(s => s.id !== id);
    this.saveSuppliers(updated);
    this.api.deleteSupplier(id).subscribe({
      error: () => {}
    });
  }

  private loadOverrides(): Record<string, { customQty: number; supplierId: string; notes: string; approved: boolean }> {
    try {
      const saved = localStorage.getItem(this.REORDER_STORAGE);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to load reorder overrides', e);
    }
    return {};
  }

  private saveOverrides(overrides: Record<string, { customQty: number; supplierId: string; notes: string; approved: boolean }>): void {
    this.customReorderOverrides.set(overrides);
    try {
      localStorage.setItem(this.REORDER_STORAGE, JSON.stringify(overrides));
    } catch (e) {
      console.error('Failed to save reorder overrides', e);
    }
  }

  updateCustomQuantity(medicineId: string, quantity: number): void {
    const current = { ...this.customReorderOverrides() };
    const prev = current[medicineId] || {
      customQty: quantity,
      supplierId: this.suppliers()[0]?.id || '',
      notes: '',
      approved: false
    };
    current[medicineId] = { ...prev, customQty: Math.max(1, quantity) };
    this.saveOverrides(current);
  }

  updateSupplier(medicineId: string, supplierId: string): void {
    const current = { ...this.customReorderOverrides() };
    const prev = current[medicineId] || {
      customQty: 10,
      supplierId,
      notes: '',
      approved: false
    };
    current[medicineId] = { ...prev, supplierId };
    this.saveOverrides(current);
  }

  updateNotes(medicineId: string, notes: string): void {
    const current = { ...this.customReorderOverrides() };
    const prev = current[medicineId] || {
      customQty: 10,
      supplierId: this.suppliers()[0]?.id || '',
      notes: '',
      approved: false
    };
    current[medicineId] = { ...prev, notes };
    this.saveOverrides(current);
  }

  approveSingleReorder(medicineId: string): void {
    const current = { ...this.customReorderOverrides() };
    const prev = current[medicineId] || {
      customQty: 10,
      supplierId: this.suppliers()[0]?.id || '',
      notes: '',
      approved: false
    };
    current[medicineId] = { ...prev, approved: true };
    this.saveOverrides(current);
  }

  approveAllReorders(): void {
    const current = { ...this.customReorderOverrides() };
    this.activeReorders().forEach(item => {
      const prev = current[item.medicineId] || {
        customQty: item.customQty,
        supplierId: item.supplierId,
        notes: '',
        approved: false
      };
      current[item.medicineId] = { ...prev, approved: true };
    });
    this.saveOverrides(current);
  }

  revokeApproval(medicineId: string): void {
    const current = { ...this.customReorderOverrides() };
    if (current[medicineId]) {
      current[medicineId] = { ...current[medicineId], approved: false };
      this.saveOverrides(current);
    }
  }

  // Format professional Purchase Order message for WhatsApp
  generateWhatsAppUrl(item: ReorderItem): string {
    const supplier = this.suppliers().find(s => s.id === item.supplierId) || this.suppliers()[0];
    const phone = (supplier?.whatsappNumber || '919876543210').replace(/[^0-9]/g, '');

    const message = 
`*🏥 PURCHASE ORDER - MEDI PHARMACY*
----------------------------------------
*To:* ${supplier.name}
*Attention:* ${supplier.contactPerson}

*URGENT STOCK REORDER REQUEST:*
• *Medicine:* ${item.medicineName}
• *Composition:* ${item.genericName}
• *Packaging:* ${item.packaging}
• *Order Qty:* ${item.customQty} Packs
• *Est. Rate:* ₹${item.estimatedUnitPrice}/pack
• *Est. Total:* ₹${item.totalCost}

*Special Instructions:*
${item.customNotes || 'Please dispatch earliest batch with min 12+ months expiry.'}

*Authorized by:* Store Owner / Chief Pharmacist
*Timestamp:* ${new Date().toLocaleString()}
----------------------------------------
_Generated automatically via Medi Store Management System_`;

    return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;
  }

  // Generate Email mailto: URL with pre-filled subject and table
  generateEmailUrl(item: ReorderItem): string {
    const supplier = this.suppliers().find(s => s.id === item.supplierId) || this.suppliers()[0];
    const subject = encodeURIComponent(`Purchase Order [URGENT]: ${item.medicineName} (${item.customQty} Packs) - Medi Pharmacy`);
    
    const body = encodeURIComponent(
`Dear ${supplier.contactPerson || supplier.name},

Please process our purchase order for the following medicine urgently:

Medicine Name: ${item.medicineName}
Composition: ${item.genericName}
Packaging: ${item.packaging}
Quantity Required: ${item.customQty} Packs
Estimated Cost: INR ${item.totalCost}

Notes / Instructions:
${item.customNotes || 'Ensure batches have at least 1-year shelf life.'}

Delivery Address:
Medi Pharmacy & Healthcare Store
Main Counter, Drug License No: MH-MZ4-20B-10928
GSTIN: 27AABCM1122D1Z9

Authorized by Store Owner.
Thank you,
Medi Pharmacy Management System`
    );

    return `mailto:${supplier.email}?subject=${subject}&body=${body}`;
  }

  // Bulk WhatsApp Order generation
  generateBulkWhatsAppUrl(supplierId: string): string {
    const supplier = this.suppliers().find(s => s.id === supplierId) || this.suppliers()[0];
    const items = this.activeReorders().filter(r => r.supplierId === supplierId && r.status === 'APPROVED');
    const phone = (supplier?.whatsappNumber || '919876543210').replace(/[^0-9]/g, '');

    let itemsList = '';
    let grandTotal = 0;

    items.forEach((item, index) => {
      itemsList += `${index + 1}. *${item.medicineName}* (${item.packaging})\n   Qty: *${item.customQty} packs* | Est: ₹${item.totalCost}\n`;
      grandTotal += item.totalCost;
    });

    const message = 
`*🏥 CONSOLIDATED PURCHASE ORDER - MEDI PHARMACY*
----------------------------------------
*To:* ${supplier.name}
*Attn:* ${supplier.contactPerson}

*Approved Order Items (${items.length}):*
${itemsList}
*Estimated Order Total:* ₹${grandTotal.toFixed(2)}

*Authorization:* Approved by Store Owner
*Date:* ${new Date().toLocaleDateString()}
Please confirm delivery timeline.
----------------------------------------`;

    return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;
  }

  markAsReceived(medicineId: string, packsReceived: number): void {
    this.inventoryService.restockMedicine(medicineId, packsReceived);
    // Reset override
    const current = { ...this.customReorderOverrides() };
    delete current[medicineId];
    this.saveOverrides(current);
  }

  private loadWholesalerCatalog(): WholesalerStockItem[] {
    try {
      const saved = localStorage.getItem(this.WHOLESALER_CATALOG_STORAGE);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to load wholesaler catalog', e);
    }
    return [];
  }

  private saveWholesalerCatalog(items: WholesalerStockItem[]): void {
    this.wholesalerCatalog.set(items);
    try {
      localStorage.setItem(this.WHOLESALER_CATALOG_STORAGE, JSON.stringify(items));
    } catch (e) {
      console.error('Failed to save wholesaler catalog', e);
    }
  }

  importWholesalerStockCsv(supplierId: string, csvText: string): { importedCount: number; error?: string } {
    const supplier = this.suppliers().find(s => s.id === supplierId);
    if (!supplier) {
      return { importedCount: 0, error: 'Please select a valid distributor/wholesaler first.' };
    }

    const lines = csvText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l.length > 0);

    if (lines.length < 2) {
      return { importedCount: 0, error: 'CSV must contain a header row and at least one medicine row.' };
    }

    const splitCsvLine = (line: string): string[] => {
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    };

    const headers = splitCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const findCol = (candidates: string[]): number =>
      headers.findIndex(h => candidates.some(c => h.includes(c)));

    const nameIdx = findCol(['medicine', 'item', 'product', 'brand', 'drug', 'name']);
    const companyIdx = findCol(['company', 'mfg', 'maker', 'manufacturer']);
    const batchIdx = findCol(['batch', 'lot']);
    const expIdx = findCol(['exp', 'expiry']);
    const qtyIdx = findCol(['qty', 'stock', 'closing', 'balance', 'avail']);
    const ptrIdx = findCol(['ptr', 'rate', 'pts', 'price', 'net']);
    const mrpIdx = findCol(['mrp']);
    const schemeIdx = findCol(['scheme', 'offer', 'deal', 'free']);

    if (nameIdx === -1) {
      return { importedCount: 0, error: 'Could not find a Medicine/Item Name column in the CSV header.' };
    }

    const nowIso = new Date().toISOString();
    const parsedItems: WholesalerStockItem[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const medName = (cols[nameIdx] || '').trim();
      if (!medName) continue;

      const qtyVal = qtyIdx >= 0 ? parseFloat((cols[qtyIdx] || '0').replace(/[^0-9.-]/g, '')) : 0;
      const ptrVal = ptrIdx >= 0 ? parseFloat((cols[ptrIdx] || '0').replace(/[^0-9.-]/g, '')) : 0;
      const mrpVal = mrpIdx >= 0 ? parseFloat((cols[mrpIdx] || '0').replace(/[^0-9.-]/g, '')) : 0;

      parsedItems.push({
        id: `ws-${supplier.id}-${i}-${Date.now()}`,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierWhatsapp: supplier.whatsappNumber || supplier.phone || '',
        medicineName: medName,
        company: companyIdx >= 0 ? (cols[companyIdx] || '').trim() : '',
        batch: batchIdx >= 0 ? (cols[batchIdx] || '').trim() : '',
        expiry: expIdx >= 0 ? (cols[expIdx] || '').trim() : '',
        availableQty: isNaN(qtyVal) ? 0 : Math.max(0, Math.round(qtyVal)),
        ptr: isNaN(ptrVal) ? 0 : +ptrVal.toFixed(2),
        mrp: isNaN(mrpVal) ? 0 : +mrpVal.toFixed(2),
        scheme: schemeIdx >= 0 ? (cols[schemeIdx] || '').trim() : '',
        updatedAt: nowIso
      });
    }

    const otherSuppliers = this.wholesalerCatalog().filter(item => item.supplierId !== supplier.id);
    this.saveWholesalerCatalog([...otherSuppliers, ...parsedItems]);

    return { importedCount: parsedItems.length };
  }

  clearWholesalerStock(supplierId?: string): void {
    if (!supplierId) {
      this.saveWholesalerCatalog([]);
    } else {
      this.saveWholesalerCatalog(this.wholesalerCatalog().filter(i => i.supplierId !== supplierId));
    }
  }

  generateWholesalerOrderWhatsAppUrl(
    items: { item: WholesalerStockItem; orderQty: number }[],
    supplierId: string,
    storeName: string
  ): string {
    const supplier = this.suppliers().find(s => s.id === supplierId);
    const rawDigits = (supplier?.whatsappNumber || supplier?.phone || '').replace(/\D/g, '');
    let phone = '';
    if (rawDigits.length === 10) {
      phone = `91${rawDigits}`;
    } else if (rawDigits.length >= 10) {
      phone = rawDigits;
    }

    let estTotal = 0;
    const itemLines = items.map((entry, idx) => {
      const lineTotal = entry.item.ptr > 0 ? +(entry.item.ptr * entry.orderQty).toFixed(2) : 0;
      estTotal += lineTotal;
      const schemeTxt = entry.item.scheme ? ` [Scheme: ${entry.item.scheme}]` : '';
      const rateTxt = entry.item.ptr > 0 ? ` @ ₹${entry.item.ptr}` : '';
      return `${idx + 1}. *${entry.item.medicineName}*${schemeTxt}\n   Qty: *${entry.orderQty}*${rateTxt}`;
    });

    const lines = [
      `*📦 B2B STOCK ORDER — ${storeName}*`,
      `To: ${supplier?.name || 'Wholesaler'}`,
      '--------------------------------',
      ...itemLines,
      '--------------------------------',
      estTotal > 0 ? `*Est. Order Value (PTR):* ₹${estTotal.toFixed(2)}` : '',
      `Date: ${new Date().toLocaleDateString('en-IN')}`,
      'Please confirm stock & dispatch.'
    ].filter(l => l !== '');

    const text = encodeURIComponent(lines.join('\n'));
    return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
  }
}
