package com.medi.app.repository;

import com.medi.app.entity.StockWriteOff;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface StockWriteOffRepository extends JpaRepository<StockWriteOff, Long> {
    List<StockWriteOff> findByStoreIdOrderByTimestampDesc(Long storeId);
    List<StockWriteOff> findAllByOrderByTimestampDesc();
}
