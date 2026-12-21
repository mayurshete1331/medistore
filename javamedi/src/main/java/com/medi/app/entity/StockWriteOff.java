package com.medi.app.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

@Entity
@Table(name = "stock_write_offs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StockWriteOff {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "store_id")
    private Long storeId;

    @Column(nullable = false)
    private Long medicineId;

    @Column(nullable = false)
    private String medicineName;

    private Long batchId;
    private String batchNumber;
    private String expiryDate;

    @Column(nullable = false)
    private Integer quantityPacks;

    @Column(nullable = false)
    private String reason; // EXPIRED, DAMAGED, RETURNED_TO_DISTRIBUTOR, DESTROYED

    @Column(length = 500)
    private String notes;

    private String loggedBy;

    @Column(nullable = false)
    private LocalDateTime timestamp;
}
