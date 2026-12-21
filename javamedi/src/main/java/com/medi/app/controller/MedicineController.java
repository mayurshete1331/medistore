package com.medi.app.controller;

import com.medi.app.dto.MedicineDtos;
import com.medi.app.entity.Batch;
import com.medi.app.entity.Medicine;
import com.medi.app.entity.StockWriteOff;
import com.medi.app.service.InventoryService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/medicines")
@RequiredArgsConstructor
@Tag(name = "Medicine Catalog & Inventory", description = "Drug Master, Batch tracking, and FEFO allocation")
public class MedicineController {

    private final InventoryService inventoryService;

    @GetMapping
    @Operation(summary = "Search or filter medicines by brand, generic salt, or category, optionally scoped by storeId")
    public ResponseEntity<List<Medicine>> getMedicines(
            @RequestParam(required = false) Long storeId,
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String category) {

        if (category != null && !category.trim().isEmpty() && !"ALL".equalsIgnoreCase(category)) {
            return ResponseEntity.ok(inventoryService.getMedicinesByCategory(storeId, category));
        }
        return ResponseEntity.ok(inventoryService.searchMedicines(storeId, query));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get single medicine details by ID")
    public ResponseEntity<Medicine> getMedicineById(@PathVariable Long id) {
        return ResponseEntity.ok(inventoryService.getMedicineById(id));
    }

    @GetMapping("/{id}/fefo-batches")
    @Operation(summary = "Get active batches for a medicine ordered by earliest expiry (FEFO)")
    public ResponseEntity<List<Batch>> getFefoBatches(@PathVariable Long id) {
        return ResponseEntity.ok(inventoryService.getFefoBatches(id));
    }

    @GetMapping("/low-stock")
    @Operation(summary = "Get all medicines with current stock at or below reorder threshold")
    public ResponseEntity<List<Medicine>> getLowStockMedicines(@RequestParam(required = false) Long storeId) {
        return ResponseEntity.ok(inventoryService.getLowStockMedicines(storeId));
    }

    @PostMapping
    @Operation(summary = "Add a new medicine and initial batch to the Master Catalog")
    public ResponseEntity<Medicine> addMedicine(@Valid @RequestBody MedicineDtos.CreateMedicineRequest req) {
        Medicine created = inventoryService.addMedicine(req);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PostMapping("/{id}/batches")
    @Operation(summary = "Add an inward stock batch to an existing medicine")
    public ResponseEntity<Batch> addBatch(
            @PathVariable Long id,
            @Valid @RequestBody MedicineDtos.AddBatchRequest req) {
        Batch batch = inventoryService.addBatch(id, req);
        return ResponseEntity.status(HttpStatus.CREATED).body(batch);
    }

    @PutMapping("/{id}/schedule")
    @Operation(summary = "Update Schedule H / H1 / Narcotic flags for a medicine anytime")
    public ResponseEntity<Medicine> updateScheduleFlags(
            @PathVariable Long id,
            @RequestBody MedicineDtos.UpdateScheduleRequest req) {
        return ResponseEntity.ok(inventoryService.updateScheduleFlags(id, req));
    }

    @PostMapping("/{id}/write-off")
    @Operation(summary = "Log expired/damaged/returned stock write-off and deduct batch quantity")
    public ResponseEntity<StockWriteOff> recordWriteOff(
            @PathVariable Long id,
            @RequestBody MedicineDtos.WriteOffRequest req) {
        return ResponseEntity.status(HttpStatus.CREATED).body(inventoryService.recordWriteOff(id, req));
    }

    @GetMapping("/write-offs")
    @Operation(summary = "Get expiry & breakage write-off log")
    public ResponseEntity<List<StockWriteOff>> getWriteOffs(@RequestParam(required = false) Long storeId) {
        return ResponseEntity.ok(inventoryService.getWriteOffs(storeId));
    }

    @PostMapping("/import")
    @Operation(summary = "Bulk import medicines and initial batches (store migration)")
    public ResponseEntity<MedicineDtos.BulkImportResultDto> bulkImport(
            @RequestBody List<MedicineDtos.BulkImportItemDto> items,
            @RequestParam(required = false) Long storeId) {
        return ResponseEntity.ok(inventoryService.bulkImportMedicines(items, storeId));
    }
}
