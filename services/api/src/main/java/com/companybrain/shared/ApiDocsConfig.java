package com.companybrain.shared;

import io.swagger.v3.oas.models.media.Schema;
import java.lang.annotation.Annotation;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springdoc.core.customizers.PropertyCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Makes the OpenAPI contract precise enough to generate a strict client: every property is
 * required unless marked {@link Nullable}, and nullable ones allow null.
 */
@Configuration(proxyBeanMethods = false)
class ApiDocsConfig {
  private static final String NULLABLE = "x-cb-nullable";

  @Bean
  PropertyCustomizer nullableProperties() {
    return (property, type) -> {
      Annotation[] annotations = type.getCtxAnnotations();
      boolean nullable = annotations != null
          && java.util.Arrays.stream(annotations).anyMatch(a -> a.annotationType() == Nullable.class);
      if (!nullable || property == null) return property;
      property.addExtension(NULLABLE, true);
      Set<String> types = property.getTypes() == null ? new LinkedHashSet<>() : new LinkedHashSet<>(property.getTypes());
      if (types.isEmpty() && property.getType() != null) types.add(property.getType());
      if (!types.isEmpty()) {
        types.add("null");
        property.setTypes(types);
      }
      return property;
    };
  }

  @Bean
  OpenApiCustomizer requiredByDefault() {
    return api -> {
      if (api.getComponents() == null || api.getComponents().getSchemas() == null) return;
      for (Schema<?> schema : api.getComponents().getSchemas().values()) {
        @SuppressWarnings("rawtypes")
        Map<String, Schema> properties = schema.getProperties();
        if (properties == null) continue;
        var required = new ArrayList<String>();
        properties.forEach((name, property) -> {
          boolean nullable = property.getExtensions() != null && property.getExtensions().remove(NULLABLE) != null;
          if (property.getExtensions() != null && property.getExtensions().isEmpty()) property.setExtensions(null);
          if (!nullable) required.add(name);
        });
        schema.setRequired(required.isEmpty() ? null : required);
      }
    };
  }
}
