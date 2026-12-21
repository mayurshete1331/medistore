package com.medi.app.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

public class MedicineDtos {

    @Data
    public static class CreateMedicineRequest {
        private Long storeId;

        @NotBlank(message = "Brand name is required")
        private String brandName;

        @NotBlank(message = "Generic composition is required")
        private String genericName;

        @NotBlank(message = "Category is required")
        private String category;

        private String manufacturer;
        private String hsnCode;
        private Integer gstRate;
        private String packaging;
        private Integer unitsPerPack;
        private String unitLabel;
        private String rackLocation;

        private Boolean isScheduleH;
        private Boolean isScheduleH1;
        private Boolean isNarcotic;

        private Integer reorderLevel;
        private Integer defaultReorderQty;

        @NotNull(message = "Initial batch information is required")
        private InitialBatchDto initialBatch;
    }

    @Data
    public static class InitialBatchDto {
        @NotBlank(message = "Batch number is required")
        private String batchNumber;

        private String mfgDate;
        private String expiryDate;
        private Double purchasePrice;
        private Double mrp;
        private Double salePrice;
        private Integer stockPacks;
    }

    @Data
    public static class AddBatchRequest {
        @NotBlank
        private String batchNumber;
        private String mfgDate;
        private String expiryDate;
        private Double purchasePrice;
        private Double mrp;
        private Double salePrice;
        private Integer stockPacks;
    }

    @Data
    public static class UpdateScheduleRequest {
        private Boolean isScheduleH;
        private Boolean isScheduleH1;
        private Boolean isNarcotic;
    }

    @Data
    public static class WriteOffRequest {
        private Long storeId;
        private Long batchId;
        private Integer quantityPacks;
        private String reason; // EXPIRED, DAMAGED, RETURNED_TO_DISTRIBUTOR, DESTROYED
        private String notes;
        private String loggedBy;
    }

    @Data
    public static class BulkImportItemDto {
        private Long storeId;
        private String brandName;
        private String genericName;
        private String category;
        private String manufacturer;
        private String hsnCode;
        private Integer gstRate;
        private String packaging;
        private Integer unitsPerPack;
        private String unitLabel;
        private String rackLocation;
        private Boolean isScheduleH;
        private Boolean isScheduleH1;
        private Boolean isNarcotic;
        private String barcode;
        private String batchNumber;
        private String expiryDate;
        private Double purchasePrice;
        private Double mrp;
        private Double salePrice;
        private Integer stockPacks;
    }

    @Data
    public static class BulkImportResultDto {
        private int importedCount;
        private int skippedCount;
        private java.util.List<String> errors;
    }
}
