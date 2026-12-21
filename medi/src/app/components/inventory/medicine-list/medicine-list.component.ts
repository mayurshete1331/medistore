import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InventoryService } from '../../../core/services/inventory.service';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { Medicine, MedicineCategory } from '../../../core/models/medicine.model';
import { AddMedicineModalComponent } from '../add-medicine-modal/add-medicine-modal.component';
import { PurchaseInwardModalComponent } from '../purchase-inward-modal/purchase-inward-modal.component';

@Component({
    selector: 'app-medicine-list',
    imports: [CommonModule, FormsModule, AddMedicineModalComponent, PurchaseInwardModalComponent],
    templateUrl: './medicine-list.component.html',
    styleUrls: ['./medicine-list.component.scss']
})
export class MedicineListComponent {
  inventoryService = inject(InventoryService);
  apiService = inject(ApiService);
  authService = inject(AuthService);

  searchQuery = signal('');
  selectedCategory = signal<string>('ALL');
  stockFilter = signal<'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'EXPIRING'>('ALL');
  showAddModal = signal(false);
  showInwardModal = signal(false);
  inwardToastMessage = signal<string | null>(null);
  expandedMedId = signal<string | null>(null);

  // Quick Restock state
  restockingMedId = signal<string | null>(null);
  restockQuantity = signal<number>(10);

  scheduleEditMed = signal<Medicine | null>(null);
  editScheduleH = signal(false);
  editScheduleH1 = signal(false);
  editNarcotic = signal(false);

  writeOffMed = signal<Medicine | null>(null);
  writeOffBatchId = signal<string>('');
  writeOffQty = signal<number>(1);
  writeOffReason = signal<'EXPIRED' | 'DAMAGED' | 'RETURNED_TO_DISTRIBUTOR' | 'DESTROYED'>('EXPIRED');
  writeOffNotes = signal<string>('');
  isSavingWriteOff = signal(false);

  showImportModal = signal(false);
  importRows = signal<any[]>([]);
  importFileName = signal<string>('');
  isImporting = signal(false);
  importResultMsg = signal<string | null>(null);

  categories = ['ALL', ...this.inventoryService.categories];
  medicines = this.inventoryService.medicines;
  lowStockList = this.inventoryService.lowStockMedicines;
  expiringBatches = this.inventoryService.expiringSoonBatches;
  totalValuation = this.inventoryService.totalValuation;

  filteredMedicines = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    const cat = this.selectedCategory();
    const filter = this.stockFilter();

    return this.medicines().filter(med => {
      // Search match
      const matchSearch = !query || 
        med.brandName.toLowerCase().includes(query) ||
        med.genericName.toLowerCase().includes(query) ||
        med.manufacturer.toLowerCase().includes(query) ||
        med.rackLocation.toLowerCase().includes(query);

      // Category match
      const matchCat = cat === 'ALL' || med.category === cat;

      // Stock status filter
      let matchStock = true;
      if (filter === 'IN_STOCK') {
        matchStock = med.totalStockPacks > med.reorderLevel;
      } else if (filter === 'LOW_STOCK') {
        matchStock = med.totalStockPacks <= med.reorderLevel;
      } else if (filter === 'EXPIRING') {
        const expiringMedIds = new Set(this.expiringBatches().map(e => e.medicine.id));
        matchStock = expiringMedIds.has(med.id);
      }

      return matchSearch && matchCat && matchStock;
    });
  });

  toggleExpand(medId: string): void {
    if (this.expandedMedId() === medId) {
      this.expandedMedId.set(null);
    } else {
      this.expandedMedId.set(medId);
    }
  }

  openRestock(medId: string, event: Event): void {
    event.stopPropagation();
    this.restockingMedId.set(medId);
    this.restockQuantity.set(20);
  }

  confirmRestock(medId: string): void {
    if (this.restockQuantity() > 0) {
      this.inventoryService.restockMedicine(medId, this.restockQuantity());
      this.restockingMedId.set(null);
    }
  }

  cancelRestock(): void {
    this.restockingMedId.set(null);
  }

  isExpiring(batchExpiry: string): boolean {
    const today = new Date();
    const exp = new Date(batchExpiry + '-01');
    const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays < 180; // less than 6 months
  }

  onStockImported(result: any): void {
    const packs = result?.totalPacksAdded || 0;
    const items = result?.itemsImported || 0;
    this.inwardToastMessage.set(`✓ Purchase Inward Success: ${packs} packs added across ${items} medicines!`);
    setTimeout(() => {
      this.inwardToastMessage.set(null);
    }, 6000);
  }

  openScheduleModal(med: Medicine, event: Event): void {
    event.stopPropagation();
    this.scheduleEditMed.set(med);
    this.editScheduleH.set(!!med.isScheduleH);
    this.editScheduleH1.set(!!med.isScheduleH1);
    this.editNarcotic.set(!!med.isNarcotic);
  }

  saveScheduleFlags(): void {
    const med = this.scheduleEditMed();
    if (!med) return;
    this.inventoryService.updateMedicineSchedule(med.id, {
      isScheduleH: this.editScheduleH(),
      isScheduleH1: this.editScheduleH1(),
      isNarcotic: this.editNarcotic()
    });
    this.inwardToastMessage.set(`✓ Updated Schedule flags for ${med.brandName}.`);
    setTimeout(() => this.inwardToastMessage.set(null), 4000);
    this.scheduleEditMed.set(null);
  }

  openWriteOffModal(med: Medicine, event: Event): void {
    event.stopPropagation();
    this.writeOffMed.set(med);
    this.writeOffBatchId.set(med.batches?.[0]?.id ? String(med.batches[0].id) : '');
    this.writeOffQty.set(1);
    this.writeOffReason.set('EXPIRED');
    this.writeOffNotes.set('');
  }

  submitWriteOff(): void {
    const med = this.writeOffMed();
    if (!med || this.writeOffQty() <= 0) return;
    this.isSavingWriteOff.set(true);
    const storeId = Number(this.authService.selectedStore()?.id || this.authService.currentUser()?.storeId || 1);
    this.apiService.recordWriteOff(med.id, {
      storeId,
      batchId: this.writeOffBatchId() ? Number(this.writeOffBatchId()) : undefined,
      quantityPacks: this.writeOffQty(),
      reason: this.writeOffReason(),
      notes: this.writeOffNotes().trim(),
      loggedBy: this.authService.currentUser()?.name || 'Store Owner'
    }).subscribe({
      next: () => {
        this.isSavingWriteOff.set(false);
        this.writeOffMed.set(null);
        this.inventoryService.syncWithBackend(String(storeId));
        this.inwardToastMessage.set(`✓ Logged ${this.writeOffReason()} write-off for ${med.brandName}.`);
        setTimeout(() => this.inwardToastMessage.set(null), 5000);
      },
      error: (err) => {
        this.isSavingWriteOff.set(false);
        alert(err?.error?.message || 'Could not record write-off. Check batch quantity.');
      }
    });
  }

  exportStockCsv(): void {
    const esc = (v: any) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const header = 'Brand Name,Generic Salt,Category,Rack,Stock Packs,MRP,Sale Price,Earliest Expiry,Schedule H,Schedule H1,Narcotic';
    const rows = this.filteredMedicines().map(m => [
      esc(m.brandName), esc(m.genericName), esc(m.category), esc(m.rackLocation),
      m.totalStockPacks, m.batches?.[0]?.mrp ?? 0, m.batches?.[0]?.salePrice ?? 0,
      esc(m.batches?.[0]?.expiryDate ?? ''), m.isScheduleH ? 'Yes' : 'No', m.isScheduleH1 ? 'Yes' : 'No', m.isNarcotic ? 'Yes' : 'No'
    ].join(','));
    const blob = new Blob(['\uFEFF' + header + '\n' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medistore-stock-list.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  downloadSampleCsv(): void {
    const headers = 'brandName,genericName,category,manufacturer,hsnCode,gstRate,packaging,unitsPerPack,unitLabel,rackLocation,isScheduleH,isScheduleH1,isNarcotic,barcode,batchNumber,expiryDate,purchasePrice,mrp,salePrice,stockPacks';
    const sample1 = 'Dolo 650,Paracetamol 650mg,Tablet,Micro Labs,3004,12,15 Tablets/Strip,15,Tab,Rack A-01,false,false,false,890123456001,DL65-01,2027-08-31,22.00,33.60,32.00,50';
    const sample2 = 'Azithral 500,Azithromycin 500mg,Tablet,Alembic,3004,12,5 Tablets/Strip,5,Tab,Rack B-02,true,true,false,890123456002,AZ5-09,2027-06-30,85.00,119.00,115.00,30';
    const blob = new Blob([headers + '\n' + sample1 + '\n' + sample2 + '\n'], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medistore-migration-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  onCsvFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;
    this.importFileName.set(file.name);
    this.importResultMsg.set(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
      if (lines.length < 2) {
        this.importRows.set([]);
        return;
      }
      const headers = lines[0].split(',').map(h => h.trim());
      const rows = lines.slice(1).map(line => {
        const cols = line.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        const obj: any = {};
        headers.forEach((h, idx) => {
          const v = cols[idx] ?? '';
          if (['gstRate', 'unitsPerPack', 'stockPacks'].includes(h)) {
            obj[h] = v ? parseInt(v, 10) : undefined;
          } else if (['purchasePrice', 'mrp', 'salePrice'].includes(h)) {
            obj[h] = v ? parseFloat(v) : undefined;
          } else if (['isScheduleH', 'isScheduleH1', 'isNarcotic'].includes(h)) {
            obj[h] = v.toLowerCase() === 'true' || v === '1' || v.toLowerCase() === 'yes';
          } else {
            obj[h] = v;
          }
        });
        return obj;
      }).filter(r => r.brandName);
      this.importRows.set(rows);
    };
    reader.readAsText(file);
    input.value = '';
  }

  submitCsvImport(): void {
    const rows = this.importRows();
    if (rows.length === 0) return;
    this.isImporting.set(true);
    const storeId = this.authService.selectedStore()?.id || this.authService.currentUser()?.storeId || 1;
    this.apiService.bulkImportMedicines(rows, storeId).subscribe({
      next: (res) => {
        this.isImporting.set(false);
        this.importResultMsg.set(`✓ Imported ${res.importedCount} medicines (Skipped: ${res.skippedCount}).`);
        this.inventoryService.syncWithBackend(String(storeId));
        this.importRows.set([]);
      },
      error: (err) => {
        this.isImporting.set(false);
        this.importResultMsg.set('⛔ Import failed: ' + (err?.error?.message || 'Check CSV format'));
      }
    });
  }
}
