/* 2 MiB Pico flash; last 8 KiB belongs to the two-sector XP journal.
 * Hardware flash size remains 2 MiB in C; only the linkable image is reduced. */
FLASH(rx) : ORIGIN = 0x10000000, LENGTH = 2040K
