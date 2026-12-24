package com.companybrain.inbox;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.SessionUser;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

/** One broken module must not blank everybody's Inbox. */
class WorkQueuesTest {
  @AfterEach
  void signOut() {
    SecurityContextHolder.clearContext();
  }

  private static WorkQueueSource source(List<WorkItem> items, Map<String, Integer> counts) {
    var s = Mockito.mock(WorkQueueSource.class);
    Mockito.when(s.items(Mockito.anyInt())).thenReturn(items);
    Mockito.when(s.counts()).thenReturn(counts);
    return s;
  }

  @Test
  void aFailingSourceIsLeftOutAndTheRestStillShow() {
    SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken(Mockito.mock(SessionUser.class), null));
    var item = Mockito.mock(WorkItem.class);
    Mockito.when(item.category()).thenReturn(WorkItem.TASK);
    var good = source(List.of(item), Map.of(WorkItem.TASK, 1));
    var broken = Mockito.mock(WorkQueueSource.class);
    Mockito.when(broken.items(Mockito.anyInt())).thenThrow(new IllegalStateException("bad query"));
    Mockito.when(broken.counts()).thenThrow(new IllegalStateException("bad query"));

    var partial = new WorkQueues(List.of(broken, good)).view("inbox");
    assertThat(partial.items()).containsExactly(item);
    assertThat(partial.counts().inbox()).isEqualTo(1);
    assertThat(partial.incomplete()).isTrue();

    assertThat(new WorkQueues(List.of(good)).view("inbox").incomplete()).isFalse();
  }
}
