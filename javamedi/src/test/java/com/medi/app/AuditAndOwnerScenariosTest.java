package com.medi.app;

import com.medi.app.controller.AuditController;
import com.medi.app.dto.BillingDtos;
import com.medi.app.dto.MedicineDtos;
import com.medi.app.entity.*;
import com.medi.app.exception.InsufficientStockException;
import com.medi.app.repository.*;
import com.medi.app.service.BillingService;
import com.medi.app.service.InventoryService;
import com.medi.app.service.SequenceGeneratorService;
import com.medi.app.service.StoreHistoryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.ResponseEntity;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AuditAndOwnerScenariosTest {

    @Mock private InvoiceRepository invoiceRepository;
    @Mock private MedicineRepository medicineRepository;
    @Mock private BatchRepository batchRepository;
    @Mock private StockWriteOffRepository stockWriteOffRepository;
    @Mock private SequenceGeneratorService sequenceGeneratorService;
    @Mock private StoreHistoryService storeHistoryService;
    @Mock private UserRepository userRepository;
    @Mock private StoreAffiliationRepository storeAffiliationRepository;

    private InventoryService inventoryService;
    private BillingService billingService;
    private AuditController auditController;

    @BeforeEach
    void setUp() {
        inventoryService = new InventoryService(medicineRepository, batchRepository, stockWriteOffRepository);
        billingService = new BillingService(
                invoiceRepository,
                medicineRepository,
                batchRepository,
                sequenceGeneratorService,
                inventoryService,
                storeHistoryService,
                userRepository,
                storeAffiliationRepository
        );
        auditController = new AuditController(invoiceRepository, medicineRepository, stockWriteOffRepository);
    }

    @Test
    void ownerCanSellScheduleH1WithoutDoctorOrPatientDetails() {
        Medicine azithral = Medicine.builder()
                .id(10L).storeId(1L).brandName("Azithral 500").genericName("Azithromycin")
                .isScheduleH(true).isScheduleH1(true).isNarcotic(false).unitsPerPack(5).gstRate(12).build();
        Batch batch = Batch.builder().id(100L).medicine(azithral).batchNumber("AZ-01").expiryDate("2027-06-30")
                .salePrice(115.0).mrp(119.0).purchasePrice(85.0).stockPacks(20).looseUnits(0).version(0L).build();

        when(sequenceGeneratorService.nextInvoiceNumber()).thenReturn("INV-2026-0001");
        when(medicineRepository.findById(10L)).thenReturn(Optional.of(azithral));
        when(batchRepository.findById(100L)).thenReturn(Optional.of(batch));
        when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

        BillingDtos.CartItemDto item = new BillingDtos.CartItemDto();
        item.setMedicineId(10L);
        item.setBatchId(100L);
        item.setQuantity(1);
        item.setUnitPrice(115.0);
        item.setMrp(119.0);
        item.setGstRate(12);
        item.setSaleType("FULL_PACK");

        BillingDtos.CheckoutRequest req = new BillingDtos.CheckoutRequest();
        req.setStoreId(1L);
        req.setPaymentMode("CASH");
        req.setItems(List.of(item));

        Invoice saved = billingService.checkout(req);

        assertEquals("Walk-in Customer", saved.getCustomerName());
        assertEquals("", saved.getDoctorName());
        assertEquals("", saved.getDoctorRegNo());
        assertEquals("", saved.getCustomerAddress());
        assertTrue(saved.getHasScheduleH());
        assertTrue(saved.getHasScheduleH1());
    }

    @Test
    void scheduleH1CheckoutWithRxPhotoAndAddressAppearsInAuditorRegister() {
        Medicine med = Medicine.builder()
                .id(11L).brandName("Augmentin 625").isScheduleH(true).isScheduleH1(true).isNarcotic(false).build();
        InvoiceItem item = InvoiceItem.builder()
                .medicineId(11L).medicineName("Augmentin 625").batchNumber("AUG-9").quantity(2).build();
        Invoice inv = Invoice.builder()
                .invoiceNumber("INV-2026-0002")
                .timestamp(LocalDateTime.of(2026, 12, 21, 10, 30))
                .customerName("Ramesh \"VIP\", Sharma")
                .customerPhone("9876543210")
                .customerAddress("Andheri West, Mumbai")
                .doctorName("Dr. Sneha Roy")
                .doctorRegNo("MMC-2016-89421")
                .hasScheduleH(true)
                .hasScheduleH1(true)
                .prescriptionPhoto("data:image/jpeg;base64,/9j/4AAQSkZJRg==")
                .items(List.of(item))
                .build();

        when(medicineRepository.findAll()).thenReturn(List.of(med));
        when(invoiceRepository.findAllByOrderByTimestampDesc()).thenReturn(List.of(inv));

        ResponseEntity<List<Map<String, Object>>> resp = auditController.getScheduleH1Register(null, null, false);
        assertNotNull(resp.getBody());
        assertEquals(1, resp.getBody().size());
        Map<String, Object> row = resp.getBody().get(0);
        assertEquals("H1", row.get("scheduleType"));
        assertEquals("Andheri West, Mumbai", row.get("patientAddress"));
        assertEquals(true, row.get("hasPrescriptionPhoto"));

        ResponseEntity<byte[]> csvResp = auditController.exportCsv("H1", null, null);
        byte[] bytes = csvResp.getBody();
        assertNotNull(bytes);
        // UTF-8 BOM check for Excel compatibility
        assertEquals((byte) 0xEF, bytes[0]);
        assertEquals((byte) 0xBB, bytes[1]);
        assertEquals((byte) 0xBF, bytes[2]);
        String csvText = new String(bytes, 3, bytes.length - 3, StandardCharsets.UTF_8);
        assertTrue(csvText.contains("\"Ramesh \"\"VIP\"\", Sharma\""));
        assertTrue(csvText.contains("Yes"));
    }

    @Test
    void ownerCanEditScheduleFlagsAnytime() {
        Medicine med = Medicine.builder().id(5L).brandName("Dolo 650").isScheduleH(true).isScheduleH1(true).isNarcotic(false).build();
        when(medicineRepository.findById(5L)).thenReturn(Optional.of(med));
        when(medicineRepository.save(any(Medicine.class))).thenAnswer(inv -> inv.getArgument(0));

        MedicineDtos.UpdateScheduleRequest req = new MedicineDtos.UpdateScheduleRequest();
        req.setIsScheduleH(false);
        req.setIsScheduleH1(false);
        req.setIsNarcotic(false);

        Medicine updated = inventoryService.updateScheduleFlags(5L, req);
        assertFalse(updated.getIsScheduleH());
        assertFalse(updated.getIsScheduleH1());
        assertFalse(updated.getIsNarcotic());
    }

    @Test
    void writeOffDeductsBatchStockAndRejectsOverWriteOff() {
        Medicine med = Medicine.builder().id(20L).storeId(1L).brandName("Pan 40").build();
        Batch batch = Batch.builder().id(200L).medicine(med).batchNumber("PAN-EXP").expiryDate("2026-10-01").stockPacks(10).version(0L).build();

        when(medicineRepository.findById(20L)).thenReturn(Optional.of(med));
        when(batchRepository.findById(200L)).thenReturn(Optional.of(batch));
        when(stockWriteOffRepository.save(any(StockWriteOff.class))).thenAnswer(inv -> inv.getArgument(0));

        MedicineDtos.WriteOffRequest validReq = new MedicineDtos.WriteOffRequest();
        validReq.setBatchId(200L);
        validReq.setQuantityPacks(3);
        validReq.setReason("EXPIRED");
        validReq.setNotes("Returned to distributor");

        StockWriteOff logEntry = inventoryService.recordWriteOff(20L, validReq);
        assertEquals(7, batch.getStockPacks());
        assertEquals("EXPIRED", logEntry.getReason());
        assertEquals(3, logEntry.getQuantityPacks());

        MedicineDtos.WriteOffRequest overReq = new MedicineDtos.WriteOffRequest();
        overReq.setBatchId(200L);
        overReq.setQuantityPacks(15);
        overReq.setReason("DAMAGED");

        assertThrows(InsufficientStockException.class, () -> inventoryService.recordWriteOff(20L, overReq));
    }

    @Test
    void bulkCsvMigrationSkipsInvalidRowsAndAppliesSafeDefaults() {
        MedicineDtos.BulkImportItemDto validRow = new MedicineDtos.BulkImportItemDto();
        validRow.setBrandName("Crocin Advance");
        validRow.setMrp(20.0);

        MedicineDtos.BulkImportItemDto invalidRow = new MedicineDtos.BulkImportItemDto();
        invalidRow.setBrandName("   ");

        when(medicineRepository.save(any(Medicine.class))).thenAnswer(inv -> {
            Medicine m = inv.getArgument(0);
            m.setId(99L);
            return m;
        });

        MedicineDtos.BulkImportResultDto result = inventoryService.bulkImportMedicines(List.of(validRow, invalidRow), 1L);
        assertEquals(1, result.getImportedCount());
        assertEquals(1, result.getSkippedCount());
        assertEquals(1, result.getErrors().size());

        ArgumentCaptor<Medicine> medCaptor = ArgumentCaptor.forClass(Medicine.class);
        verify(medicineRepository, times(1)).save(medCaptor.capture());
        assertEquals("3004", medCaptor.getValue().getHsnCode());
        assertEquals(12, medCaptor.getValue().getGstRate());
        assertFalse(medCaptor.getValue().getIsScheduleH1());
    }

    @Test
    void caGstSalesCsvExportHandlesReturnsAndTaxColumns() {
        Invoice inv = Invoice.builder()
                .invoiceNumber("INV-2026-0099")
                .timestamp(LocalDateTime.of(2026, 12, 21, 14, 0))
                .customerName("Vikram")
                .customerPhone("9819944332")
                .paymentMode("UPI")
                .subtotal(100.0)
                .totalDiscount(0.0)
                .cgst(6.0)
                .sgst(6.0)
                .totalTax(12.0)
                .roundOff(0.0)
                .grandTotal(112.0)
                .isReturned(true)
                .creditNoteNumber("CN-2026-0001")
                .returnAmount(56.0)
                .build();

        when(invoiceRepository.findAllByOrderByTimestampDesc()).thenReturn(List.of(inv));

        ResponseEntity<byte[]> resp = auditController.exportCsv("SALES", "2026-12-01", "2026-12-31");
        String csv = new String(resp.getBody(), StandardCharsets.UTF_8);
        assertTrue(csv.contains("INV-2026-0099"));
        assertTrue(csv.contains("CN-2026-0001"));
        assertTrue(csv.contains("\"6.0\""));
    }
}
