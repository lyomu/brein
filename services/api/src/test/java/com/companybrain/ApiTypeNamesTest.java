package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * The OpenAPI contract names schemas by simple class name, so two different records called
 * LoginResult would be merged into one (wrong) schema. Every type the API sends or receives
 * must have a unique simple name.
 */
class ApiTypeNamesTest {
  @Test
  void apiTypesHaveUniqueNames() throws Exception {
    var scanner = new ClassPathScanningCandidateComponentProvider(false);
    scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
    Set<Class<?>> types = new HashSet<>();
    for (var bean : scanner.findCandidateComponents("com.companybrain")) {
      for (var method : Class.forName(bean.getBeanClassName()).getDeclaredMethods()) {
        collect(method.getGenericReturnType(), types);
        for (var parameter : method.getParameters()) {
          if (parameter.isAnnotationPresent(RequestBody.class)) collect(parameter.getParameterizedType(), types);
        }
      }
    }
    Map<String, List<String>> byName = new HashMap<>();
    for (var t : types) byName.computeIfAbsent(t.getSimpleName(), k -> new java.util.ArrayList<>()).add(t.getName());
    var clashes = byName.values().stream().filter(v -> v.size() > 1).toList();
    assertThat(clashes).as("API types sharing a simple name").isEmpty();
    assertThat(types).isNotEmpty();
  }

  private static void collect(Type type, Set<Class<?>> into) {
    if (type instanceof ParameterizedType p) {
      for (var arg : p.getActualTypeArguments()) collect(arg, into);
    } else if (type instanceof Class<?> c && c.isRecord() && into.add(c)) {
      for (var component : c.getRecordComponents()) collect(component.getGenericType(), into);
    }
  }
}
