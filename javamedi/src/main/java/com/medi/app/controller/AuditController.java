package com.medi.app.controller;

import com.medi.app.entity.Invoice;
import com.medi.app.entity.InvoiceItem;
import com.medi.app.entity.Medicine;
import com.medi.app.entity.StockWriteOff;
import com.medi.app.repository.InvoiceRepository;
import com.medi.app.repository.MedicineRepository;
import com.medi.app.repository.StockWriteOffRepository;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@RestController
@RequestMapping("/api/audit")
@RequiredArgsConstructor
@Tag(name = "Pharmacy Audit & Compliance", description = "Schedule H1 Register & CA/GST CSV Exports")
public class AuditController {

    private final InvoiceRepository invoiceRepository;
    private final MedicineRepository medicineRepository;
    private final StockWriteOffRepository stockWriteOffRepository;

    @GetMapping("/schedule-h1")
    @Operation(summary = "Get Schedule H1 / H / Narcotic Register entries")
    public ResponseEntity<List<Map<String, Object>>> getScheduleH1Register(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(defaultValue = "false") boolean includeAllSchedule) {

        LocalDate fromDate = parseDate(from);
        LocalDate toDate = parseDate(to);

        Map<Long, Medicine> medCache = new HashMap<>();
        medicineRepository.findAll().forEach(m -> medCache.put(m.getId(), m));

        List<Invoice> invoices = invoiceRepository.findAllByOrderByTimestampDesc();
        List<Map<String, Object>> rows = new ArrayList<>();

        for (Invoice inv : invoices) {
            if (!inDateRange(inv.getTimestamp(), fromDate, toDate)) continue;
            if (inv.getItems() == null) continue;

            for (InvoiceItem item : inv.getItems()) {
                Medicine med = item.getMedicineId() != null ? medCache.get(item.getMedicineId()) : null;
                boolean isH1 = med != null && Boolean.TRUE.equals(med.getIsScheduleH1());
                boolean isHOrX = med != null && (Boolean.TRUE.equals(med.getIsScheduleH()) || Boolean.TRUE.equals(med.getIsNarcotic()));
                boolean invFlag = Boolean.TRUE.equals(inv.getHasScheduleH1()) || (includeAllSchedule && Boolean.TRUE.equals(inv.getHasScheduleH()));

                if (isH1 || (includeAllSchedule && isHOrX) || (med == null && invFlag)) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("invoiceNumber", inv.getInvoiceNumber());
                    row.put("date", inv.getTimestamp() != null ? inv.getTimestamp().toString() : "");
                    row.put("patientName", nullSafe(inv.getCustomerName()));
                    row.put("patientPhone", nullSafe(inv.getCustomerPhone()));
                    row.put("patientAddress", nullSafe(inv.getCustomerAddress()));
                    row.put("doctorName", nullSafe(inv.getDoctorName()));
                    row.put("doctorRegNo", nullSafe(inv.getDoctorRegNo()));
                    row.put("drugName", nullSafe(item.getMedicineName()));
                    row.put("batchNumber", nullSafe(item.getBatchNumber()));
                    row.put("quantity", item.getQuantity() != null ? item.getQuantity() : 0);
                    row.put("scheduleType", isH1 ? "H1" : (med != null && Boolean.TRUE.equals(med.getIsNarcotic()) ? "X" : "H"));
                    row.put("hasPrescriptionPhoto", inv.getPrescriptionPhoto() != null && !inv.getPrescriptionPhoto().isEmpty());
                    row.put("prescriptionPhoto", inv.getPrescriptionPhoto());
                    rows.add(row);
                }
            }
        }
        return ResponseEntity.ok(rows);
    }

    @GetMapping("/gst-export")
    @Operation(summary = "1-Click CSV export for CA/GST Sales Register, Schedule H1 Register, or Write-Off Log")
    public ResponseEntity<byte[]> exportCsv(
            @RequestParam(defaultValue = "SALES") String type,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to) {

        LocalDate fromDate = parseDate(from);
        LocalDate toDate = parseDate(to);
        StringBuilder csv = new StringBuilder();
        String filename;

        if ("H1".equalsIgnoreCase(type)) {
            filename = "schedule-h1-register.csv";
            csv.append("Date,Invoice Number,Schedule,Drug Name,Batch,Qty,Patient Name,Phone,Address,Doctor Name,MCI Reg No,Rx Photo Attached\n");
            List<Map<String, Object>> rows = getScheduleH1Register(from, to, true).getBody();
            if (rows != null) {
                for (Map<String, Object> r : rows) {
                    csv.append(csvEsc(r.get("date"))).append(',')
                       .append(csvEsc(r.get("invoiceNumber"))).append(',')
                       .append(csvEsc(r.get("scheduleType"))).append(',')
                       .append(csvEsc(r.get("drugName"))).append(',')
                       .append(csvEsc(r.get("batchNumber"))).append(',')
                       .append(csvEsc(r.get("quantity"))).append(',')
                       .append(csvEsc(r.get("patientName"))).append(',')
                       .append(csvEsc(r.get("patientPhone"))).append(',')
                       .append(csvEsc(r.get("patientAddress"))).append(',')
                       .append(csvEsc(r.get("doctorName"))).append(',')
                       .append(csvEsc(r.get("doctorRegNo"))).append(',')
                       .append(Boolean.TRUE.equals(r.get("hasPrescriptionPhoto")) ? "Yes" : "No")
                       .append('\n');
                }
            }
        } else if ("WRITEOFF".equalsIgnoreCase(type)) {
            filename = "expiry-writeoff-log.csv";
            csv.append("Date,Medicine Name,Batch Number,Expiry Date,Qty Packs,Reason,Notes,Logged By\n");
            for (StockWriteOff w : stockWriteOffRepository.findAllByOrderByTimestampDesc()) {
                if (!inDateRange(w.getTimestamp(), fromDate, toDate)) continue;
                csv.append(csvEsc(w.getTimestamp())).append(',')
                   .append(csvEsc(w.getMedicineName())).append(',')
                   .append(csvEsc(w.getBatchNumber())).append(',')
                   .append(csvEsc(w.getExpiryDate())).append(',')
                   .append(csvEsc(w.getQuantityPacks())).append(',')
                   .append(csvEsc(w.getReason())).append(',')
                   .append(csvEsc(w.getNotes())).append(',')
                   .append(csvEsc(w.getLoggedBy()))
                   .append('\n');
            }
        } else {
            filename = "gst-sales-register.csv";
            csv.append("Date,Invoice Number,Customer Name,Phone,Payment Mode,Subtotal,Discount,CGST,SGST,Total Tax,Round Off,Grand Total,Returned,Credit Note,Return Amount\n");
            for (Invoice inv : invoiceRepository.findAllByOrderByTimestampDesc()) {
                if (!inDateRange(inv.getTimestamp(), fromDate, toDate)) continue;
                csv.append(csvEsc(inv.getTimestamp())).append(',')
                   .append(csvEsc(inv.getInvoiceNumber())).append(',')
                   .append(csvEsc(inv.getCustomerName())).append(',')
                   .append(csvEsc(inv.getCustomerPhone())).append(',')
                   .append(csvEsc(inv.getPaymentMode())).append(',')
                   .append(csvEsc(inv.getSubtotal())).append(',')
                   .append(csvEsc(inv.getTotalDiscount())).append(',')
                   .append(csvEsc(inv.getCgst())).append(',')
                   .append(csvEsc(inv.getSgst())).append(',')
                   .append(csvEsc(inv.getTotalTax())).append(',')
                   .append(csvEsc(inv.getRoundOff())).append(',')
                   .append(csvEsc(inv.getGrandTotal())).append(',')
                   .append(Boolean.TRUE.equals(inv.getIsReturned()) ? "Yes" : "No").append(',')
                   .append(csvEsc(inv.getCreditNoteNumber())).append(',')
                   .append(csvEsc(inv.getReturnAmount()))
                   .append('\n');
            }
        }

        byte[] bom = new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF};
        byte[] content = csv.toString().getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[bom.length + content.length];
        System.arraycopy(bom, 0, out, 0, bom.length);
        System.arraycopy(content, 0, out, bom.length, content.length);

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(out);
    }

    private LocalDate parseDate(String s) {
        if (s == null || s.trim().isEmpty()) return null;
        try { return LocalDate.parse(s.trim()); } catch (Exception e) { return null; }
    }

    private boolean inDateRange(LocalDateTime ts, LocalDate from, LocalDate to) {
        if (ts == null) return from == null && to == null;
        LocalDate d = ts.toLocalDate();
        if (from != null && d.isBefore(from)) return false;
        if (to != null && d.isAfter(to)) return false;
        return true;
    }

    private String nullSafe(String s) {
        return s != null ? s : "";
    }

    private String csvEsc(Object val) {
        if (val == null) return "";
        String s = String.valueOf(val).replace("\"", "\"\"");
        return "\"" + s + "\"";
    }
}
