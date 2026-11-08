/* Key and push-switch debounce with the sticky-press latch (plan §8.5 rule 1,
 * §9.3). Pure logic: the caller samples the raw matrix bitmap every 1 ms.
 *
 * Debounce: one integrator per input. The debounced state flips after
 * `samples` consecutive samples that disagree with it; one agreeing sample
 * restarts the count.
 *
 * Reporting: `reported` is the state the hub was last sent. An input is due
 * when its debounced state has differed from `reported` at any point since the
 * last report, even if it has since returned. So a tap between two polls gives
 * the press in one reply and the release in the next, and no tap is lost.
 * Debounce_Ack commits a report only after the reply was actually sent. */
#ifndef DEBOUNCE_H
#define DEBOUNCE_H

#include <stdint.h>

#define DEBOUNCE_INPUTS 16u /* one bit per matrix cell */

typedef struct {
    uint8_t samples;                /* consecutive opposite samples needed to flip */
    uint8_t count[DEBOUNCE_INPUTS]; /* opposite samples seen so far, per input */
    uint16_t stable;                /* debounced state, 1 = pressed */
    uint16_t reported;              /* state last sent to the hub */
    uint16_t due;                   /* inputs whose reported state must flip at the next reply */
} Debounce;

/* All inputs released, nothing due. samples >= 1. */
void Debounce_Init(Debounce *db, uint8_t samples);

/* One 1 ms sample of the raw inputs (bit set = pressed). */
void Debounce_Sample(Debounce *db, uint16_t raw);

static inline uint16_t Debounce_Stable(const Debounce *db)
{
    return db->stable;
}

/* Inputs to report in the next reply. */
static inline uint16_t Debounce_Due(const Debounce *db)
{
    return db->due;
}

/* The value to report for each due input: the opposite of what was last sent. */
static inline uint16_t Debounce_DueValues(const Debounce *db)
{
    return (uint16_t)(~db->reported & db->due);
}

/* The reply carrying these inputs (a subset of Debounce_Due) was sent. An input
 * that has already moved back stays due, so its return is reported next. */
void Debounce_Ack(Debounce *db, uint16_t sent);

#endif /* DEBOUNCE_H */
