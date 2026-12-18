package com.medi.app;

import com.medi.app.security.JwtUtils;
import com.medi.app.security.SecurityConfig;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ProductionReadinessTest {

    @Test
    void corsAllowsFirebaseHostingAndCloudRunAndRejectsUntrustedOrigins() {
        SecurityConfig securityConfig = new SecurityConfig(null, null);
        CorsConfigurationSource source = securityConfig.corsConfigurationSource();

        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/medicines");
        CorsConfiguration config = source.getCorsConfiguration(request);
        assertNotNull(config);

        assertEquals("https://medistore-prod.web.app", config.checkOrigin("https://medistore-prod.web.app"));
        assertEquals("https://medistore-prod.firebaseapp.com", config.checkOrigin("https://medistore-prod.firebaseapp.com"));
        assertEquals("https://medistore-api-xyz.run.app", config.checkOrigin("https://medistore-api-xyz.run.app"));
        assertEquals("http://localhost:4200", config.checkOrigin("http://localhost:4200"));
        assertNull(config.checkOrigin("https://evil.example.com"));
    }

    @Test
    void prodYamlHasSafeDefaultsForGcpOption2() throws Exception {
        YamlPropertySourceLoader loader = new YamlPropertySourceLoader();
        List<PropertySource<?>> sources = loader.load("prod", new ClassPathResource("application-prod.yml"));
        assertFalse(sources.isEmpty());
        PropertySource<?> prod = sources.get(0);

        String datasourceUrl = String.valueOf(prod.getProperty("spring.datasource.url"));
        assertTrue(datasourceUrl.contains("${DB_PORT:3306}"), "Default DB port should be 3306 for standard MySQL");
        assertTrue(datasourceUrl.contains("useSSL=${DB_SSL:false}"), "Default DB_SSL should be false for e2-micro MySQL");
        assertTrue(datasourceUrl.contains("requireSSL=${DB_REQUIRE_SSL:false}"), "requireSSL should not force SSL when DB_SSL=false");

        assertEquals("${SEED_DEMO_DATA:false}", String.valueOf(prod.getProperty("app.seed-demo-data")));
        assertEquals("${SWAGGER_ENABLED:false}", String.valueOf(prod.getProperty("springdoc.swagger-ui.enabled")));
        assertEquals("${SWAGGER_ENABLED:false}", String.valueOf(prod.getProperty("springdoc.api-docs.enabled")));
    }

    @Test
    void jwtUtilsGeneratesAndValidatesToken() {
        JwtUtils jwtUtils = new JwtUtils();
        ReflectionTestUtils.setField(
                jwtUtils,
                "jwtSecret",
                "2k9GqvR3TNiQ6enPkKlLgLmEBqehwd4OJKJc7gn5kFD8GskSWg//tJZ2q8qot8WpqwLqTbY/QN62fiTqXYYJIg=="
        );
        ReflectionTestUtils.setField(jwtUtils, "jwtExpirationMs", 604800000L);
        ReflectionTestUtils.setField(jwtUtils, "jwtRefreshExpirationMs", 2592000000L);

        String token = jwtUtils.generateToken("owner@medicare.com", "STORE_OWNER", 1L);
        assertTrue(jwtUtils.validateJwtToken(token));
        assertEquals("owner@medicare.com", jwtUtils.getEmailFromToken(token));
    }
}
