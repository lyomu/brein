package com.companybrain.tenancy;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;

/** Every API instance hears when a workspace changes, so a suspension applies on all of them at once. */
@Configuration(proxyBeanMethods = false)
class TenantDirectoryEvictions {
  @Bean
  RedisMessageListenerContainer tenantEvictions(RedisConnectionFactory redis, TenantDirectory directory) {
    var container = new RedisMessageListenerContainer();
    container.setConnectionFactory(redis);
    container.addMessageListener((message, pattern) -> directory.forget(new String(message.getBody(), java.nio.charset.StandardCharsets.UTF_8)),
        new ChannelTopic(TenantDirectory.EVICTIONS));
    return container;
  }
}
