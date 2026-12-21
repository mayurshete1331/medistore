import { Injectable, signal, computed, inject, effect } from '@angular/core';
import { Medicine, Batch, MedicineCategory } from '../models/medicine.model';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';

@Injectable({
  providedIn: 'root'
})
export class InventoryService {
  private api = inject(ApiService);
  private authService = inject(AuthService);

  readonly currentStoreId = computed(() => {
    return this.authService.selectedStore()?.id || this.authService.currentUser()?.storeId || '1';
  });

  readonly medicines = signal<Medicine[]>([]);

  constructor() {
    // Purge any old unscoped legacy cache
    try {
      localStorage.removeItem('medi_inventory_v1');
    } catch (e) {}

    // Initialize with active store
    const initialStoreId = this.currentStoreId();
    this.medicines.set(this.loadMedicines(initialStoreId));
    this.syncWithBackend(initialStoreId);

    // Watch for store changes (switching store or logging in as another store owner)
    effect(() => {
      const storeId = this.currentStoreId();
      const local = this.loadMedicines(storeId);
      this.medicines.set(local);
      this.syncWithBackend(storeId);
    }, { allowSignalWrites: true });
  }

  private getStorageKey(storeId?: string | number): string {
    const s = storeId != null && storeId !== '' ? String(storeId) : '1';
    return `medi_inventory_store_${s}`;
  }

  private loadMedicines(storeId?: string | number): Medicine[] {
    try {
      const key = this.getStorageKey(storeId);
      const saved = localStorage.getItem(key);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Failed to read from localStorage', e);
    }
    return [];
  }

  private saveMedicines(meds: Medicine[], storeId?: string | number): void {
    this.medicines.set(meds);
    try {
      const key = this.getStorageKey(storeId || this.currentStoreId());
      localStorage.setItem(key, JSON.stringify(meds));
    } catch (e) {
      console.error('Failed to save medicines to localStorage', e);
    }
  }

  syncWithBackend(storeId?: string | number): void {
    const targetStoreId = storeId != null ? storeId : this.currentStoreId();
    this.api.getMedicines(targetStoreId).subscribe({
      next: (backendMeds) => {
        if (backendMeds) {
          const mapped: Medicine[] = backendMeds.map((m: any) => ({
            id: String(m.id || m.brandName),
            brandName: m.brandName,
            genericName: m.genericName,
            category: m.category,
            manufacturer: m.manufacturer,
            hsnCode: m.hsnCode,
            gstRate: Number(m.gstRate),
            packaging: m.packaging,
            unitsPerPack: Number(m.unitsPerPack) || 1,
            unitLabel: m.unitLabel || 'Unit',
            rackLocation: m.rackLocation || 'Rack A-1',
            isScheduleH: !!m.isScheduleH,
            isScheduleH1: !!m.isScheduleH1,
            isNarcotic: !!m.isNarcotic,
            reorderLevel: Number(m.reorderLevel) || 10,
            defaultReorderQty: Number(m.defaultReorderQty) || 20,
            batches: (m.batches || []).map((b: any) => ({
              id: String(b.id || b.batchNumber),
              batchNumber: b.batchNumber,
              mfgDate: b.mfgDate,
              expiryDate: b.expiryDate,
              purchasePrice: Number(b.purchasePrice),
              mrp: Number(b.mrp),
              salePrice: Number(b.salePrice),
              stockPacks: Number(b.stockPacks)
            })),
            totalStockPacks: Number(m.totalStockPacks) || 0
          }));
          this.medicines.set(mapped);
          this.saveMedicines(mapped, targetStoreId);
        }
      },
      error: () => {
        // Backend offline, fallback to local storage smoothly
      }
    });
  }

  readonly categories: MedicineCategory[] = [
    'Tablet',
    'Capsule',
    'Syrup',
    'Injection',
    'Ointment',
    'Drops',
    'Inhaler',
    'Surgical & Equipment'
  ];

  // Derived computed metrics
  readonly lowStockMedicines = computed(() => {
    return this.medicines().filter(m => m.totalStockPacks <= m.reorderLevel);
  });

  readonly outOfStockMedicines = computed(() => {
    return this.medicines().filter(m => m.totalStockPacks === 0);
  });

  readonly expiringSoonBatches = computed(() => {
    const today = new Date();
    const alertThresholdMonths = 6; // flag batches expiring within 6 months
    const thresholdDate = new Date();
    thresholdDate.setMonth(today.getMonth() + alertThresholdMonths);

    const expiring: { medicine: Medicine; batch: Batch; daysUntilExpiry: number }[] = [];

    this.medicines().forEach(med => {
      med.batches.forEach(b => {
        const expDate = new Date(b.expiryDate + '-01');
        if (expDate <= thresholdDate) {
          const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          expiring.push({ medicine: med, batch: b, daysUntilExpiry: diffDays });
        }
      });
    });

    return expiring.sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
  });

  readonly totalValuation = computed(() => {
    return this.medicines().reduce((acc, med) => {
      const medValuation = med.batches.reduce((bAcc, b) => bAcc + (b.stockPacks * b.purchasePrice), 0);
      return acc + medValuation;
    }, 0);
  });

  addMedicine(data: {
    brandName: string;
    genericName: string;
    category: MedicineCategory;
    manufacturer: string;
    hsnCode: string;
    gstRate: number;
    packaging: string;
    unitsPerPack: number;
    unitLabel: string;
    rackLocation: string;
    isScheduleH: boolean;
    isScheduleH1: boolean;
    isNarcotic: boolean;
    reorderLevel: number;
    defaultReorderQty: number;
    initialBatch: {
      batchNumber: string;
      mfgDate: string;
      expiryDate: string;
      purchasePrice: number;
      mrp: number;
      salePrice: number;
      stockPacks: number;
    };
  }): Medicine {
    const newBatch: Batch = {
      id: 'b-' + Date.now(),
      batchNumber: data.initialBatch.batchNumber.toUpperCase().trim(),
      mfgDate: data.initialBatch.mfgDate,
      expiryDate: data.initialBatch.expiryDate,
      purchasePrice: Number(data.initialBatch.purchasePrice),
      mrp: Number(data.initialBatch.mrp),
      salePrice: Number(data.initialBatch.salePrice),
      stockPacks: Number(data.initialBatch.stockPacks)
    };

    const newMedicine: Medicine = {
      id: 'med-' + Date.now(),
      brandName: data.brandName.trim(),
      genericName: data.genericName.trim(),
      category: data.category,
      manufacturer: data.manufacturer.trim(),
      hsnCode: data.hsnCode.trim(),
      gstRate: Number(data.gstRate),
      packaging: data.packaging.trim(),
      unitsPerPack: Number(data.unitsPerPack) || 1,
      unitLabel: data.unitLabel.trim() || 'Unit',
      rackLocation: data.rackLocation.trim(),
      isScheduleH: !!data.isScheduleH,
      isScheduleH1: !!data.isScheduleH1,
      isNarcotic: !!data.isNarcotic,
      reorderLevel: Number(data.reorderLevel) || 10,
      defaultReorderQty: Number(data.defaultReorderQty) || 20,
      batches: [newBatch],
      totalStockPacks: newBatch.stockPacks
    };

    const targetStoreId = this.currentStoreId();
    const updated = [newMedicine, ...this.medicines()];
    this.saveMedicines(updated, targetStoreId);

    // Sync with Spring Boot backend
    this.api.addMedicine({
      storeId: targetStoreId != null ? Number(targetStoreId) : 1,
      brandName: data.brandName.trim(),
      genericName: data.genericName.trim(),
      category: data.category,
      manufacturer: data.manufacturer.trim(),
      hsnCode: data.hsnCode.trim(),
      gstRate: Number(data.gstRate),
      packaging: data.packaging.trim(),
      unitsPerPack: Number(data.unitsPerPack) || 1,
      unitLabel: data.unitLabel.trim() || 'Unit',
      rackLocation: data.rackLocation.trim(),
      isScheduleH: !!data.isScheduleH,
      isScheduleH1: !!data.isScheduleH1,
      isNarcotic: !!data.isNarcotic,
      reorderLevel: Number(data.reorderLevel) || 10,
      defaultReorderQty: Number(data.defaultReorderQty) || 20,
      initialBatch: {
        batchNumber: data.initialBatch.batchNumber.toUpperCase().trim(),
        mfgDate: data.initialBatch.mfgDate,
        expiryDate: data.initialBatch.expiryDate,
        purchasePrice: Number(data.initialBatch.purchasePrice),
        mrp: Number(data.initialBatch.mrp),
        salePrice: Number(data.initialBatch.salePrice),
        stockPacks: Number(data.initialBatch.stockPacks)
      }
    }).subscribe({
      next: (created) => {
        if (created?.id) {
          newMedicine.id = String(created.id);
          this.saveMedicines([...this.medicines()], targetStoreId);
        }
      },
      error: () => {}
    });

    return newMedicine;
  }

  addBatch(medicineId: string, batchData: Omit<Batch, 'id'>): void {
    const targetStoreId = this.currentStoreId();
    const updated = this.medicines().map(med => {
      if (med.id !== medicineId) return med;

      const newBatch: Batch = {
        id: 'b-' + Date.now(),
        ...batchData
      };
      const batches = [...med.batches, newBatch];
      const totalStockPacks = batches.reduce((sum, b) => sum + b.stockPacks, 0);

      return {
        ...med,
        batches,
        totalStockPacks
      };
    });

    this.saveMedicines(updated, targetStoreId);

    const numericId = parseInt(medicineId.replace(/\D/g, ''), 10);
    if (numericId) {
      this.api.addBatch(numericId, {
        batchNumber: batchData.batchNumber.toUpperCase().trim(),
        mfgDate: batchData.mfgDate,
        expiryDate: batchData.expiryDate,
        purchasePrice: Number(batchData.purchasePrice),
        mrp: Number(batchData.mrp),
        salePrice: Number(batchData.salePrice),
        stockPacks: Number(batchData.stockPacks)
      }).subscribe({
        next: () => {},
        error: () => {}
      });
    }
  }

  deductStock(
    medicineId: string, 
    batchId: string, 
    saleType: string = 'FULL_PACK', 
    quantity: number = 1, 
    unitsPerPack: number = 1
  ): void {
    const targetStoreId = this.currentStoreId();
    const updated = this.medicines().map(med => {
      if (med.id !== medicineId) return med;

      const upp = (unitsPerPack && unitsPerPack > 1) ? unitsPerPack : (med.unitsPerPack || 1);
      const qty = Math.max(1, quantity);

      const batches = med.batches.map(b => {
        if (b.id !== batchId) return b;

        let stockPacks = b.stockPacks;
        let looseUnits = b.looseUnits || 0;

        if (saleType === 'LOOSE_TABLETS' || saleType === 'UNIT') {
          if (upp <= 1) {
            stockPacks = Math.max(0, stockPacks - qty);
          } else {
            if (looseUnits >= qty) {
              looseUnits -= qty;
            } else {
              const needed = qty - looseUnits;
              const packsToBreak = Math.ceil(needed / upp);
              stockPacks = Math.max(0, stockPacks - packsToBreak);
              looseUnits = looseUnits + (packsToBreak * upp) - qty;
            }
          }
        } else {
          stockPacks = Math.max(0, stockPacks - qty);
        }

        return { ...b, stockPacks, looseUnits };
      });

      const totalStockPacks = batches.reduce((sum, b) => sum + b.stockPacks, 0);
      return { ...med, batches, totalStockPacks };
    });

    this.saveMedicines(updated, targetStoreId);
  }

  restockMedicine(medicineId: string, additionalPacks: number): void {
    const targetStoreId = this.currentStoreId();
    const updated = this.medicines().map(med => {
      if (med.id !== medicineId) return med;

      // Restock the latest or first active batch
      const batches = [...med.batches];
      if (batches.length > 0) {
        batches[0] = {
          ...batches[0],
          stockPacks: batches[0].stockPacks + additionalPacks
        };
      }
      const totalStockPacks = batches.reduce((sum, b) => sum + b.stockPacks, 0);
      return { ...med, batches, totalStockPacks };
    });

    this.saveMedicines(updated, targetStoreId);
  }

  resetToDefault(): void {
    const targetStoreId = this.currentStoreId();
    localStorage.removeItem(this.getStorageKey(targetStoreId));
    this.syncWithBackend(targetStoreId);
  }

  updateMedicineSchedule(medicineId: string, flags: { isScheduleH: boolean; isScheduleH1: boolean; isNarcotic: boolean }): void {
    const targetStoreId = this.currentStoreId();
    const updated = this.medicines().map(m =>
      m.id === medicineId ? { ...m, ...flags } : m
    );
    this.saveMedicines(updated, targetStoreId);
    this.api.updateScheduleFlags(medicineId, flags).subscribe({
      error: err => console.error('Failed to update schedule flags on backend:', err)
    });
  }
}
