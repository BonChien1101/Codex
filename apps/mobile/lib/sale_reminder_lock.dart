Future<void> withSaleReminderLock(Future<void> Function() operation) =>
    operation();
