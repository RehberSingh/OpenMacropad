#include "ui_state.h"
#include <limits.h>
#include <stdio.h>
#include <string.h>
void Ui_AddLog(UiState *s, uint32_t now, uint16_t source, const char *text)
{
    if (!(s->log_count && source && s->log[0].source == source &&
          (uint32_t)(now - s->log[0].ms) < 1500u)) {
        memmove(&s->log[1], &s->log[0], (UI_LOG_COUNT - 1) * sizeof(UiLog));
        if (s->log_count < UI_LOG_COUNT)
            s->log_count++;
    }
    s->log[0].ms = now;
    s->log[0].source = source;
    (void)snprintf(s->log[0].text, sizeof(s->log[0].text), "%.24s", text);
}
static void gain(UiState *s, unsigned n)
{
    s->progress.xp += n;
    while (s->progress.level < UI_MAX_LEVEL && s->progress.xp >= s->progress.level * 40u) {
        s->progress.xp -= s->progress.level * 40u;
        s->progress.level++;
        if (s->pending_levels < UI_MAX_LEVEL)
            s->pending_levels++;
    }
    if (s->progress.level == UI_MAX_LEVEL && s->progress.xp >= UI_MAX_LEVEL * 40u)
        s->progress.xp = UI_MAX_LEVEL * 40u - 1u;
}
void Ui_Init(UiState *s, uint32_t now, const UiProgress *saved)
{
    memset(s, 0, sizeof(*s));
    s->progress = (UiProgress){.level = 1};
    if (saved && saved->level >= 1 && saved->level <= UI_MAX_LEVEL &&
        saved->xp < saved->level * 40u)
        s->progress = *saved;
    s->started_ms = s->active_ms = s->overlay_ms = s->page_ms = now;
    s->mode = UI_BOOT;
    s->overlay_duration = UI_BOOT_MS;
    s->bus_percent = 100;
    s->gain_ms = now - 400u;
    Ui_AddLog(s, now, 0, "HUB POWERED ON");
}
bool Ui_IsHeld(const UiState *s)
{
    if (s->mode != UI_KEY || s->addr < 1 || s->addr > 16 || s->control >= 16)
        return false;
    return (s->modules[s->addr].held[s->type == PROTO_TYPE_ENC_PUSH] & (1u << s->control)) != 0;
}
void Ui_Tick(UiState *s, uint32_t now)
{
    if (s->noise && (uint32_t)(now - s->error_ms) >= 3000u) {
        s->noise = false;
        s->toast_ms = now;
        Ui_AddLog(s, now, 0, "BUS CLEAN");
    }
    if (s->mode != UI_NONE && s->mode != UI_SLEEP && !Ui_IsHeld(s) &&
        (uint32_t)(now - s->overlay_ms) >= s->overlay_duration) {
        s->mode = UI_NONE;
        s->page_ms = now;
    }
    if (s->celebration &&
        (uint32_t)(now - s->celebration_ms) >= (s->celebration == UI_QUEST ? 4000u : 3400u))
        s->celebration = UI_CELEBRATE_NONE;
    if (!s->celebration && s->mode != UI_BOOT && s->mode != UI_SLEEP) {
        if (s->pending_levels) {
            s->pending_levels--;
            s->celebration = UI_LEVEL_UP;
        } else if (s->quest_pending) {
            s->quest_pending = false;
            s->celebration = UI_QUEST;
        }
        s->celebration_ms = now;
    }
    if (s->mode == UI_NONE && (uint32_t)(now - s->page_ms) >= UI_PAGE_MS) {
        s->page = (uint8_t)((s->page + 1u) % 3u);
        s->page_ms = now;
    }
    bool held = false;
    for (unsigned a = 1; a <= 16; a++)
        held |= (s->modules[a].held[0] | s->modules[a].held[1]) != 0;
    if (s->mode == UI_NONE && !held && !s->celebration &&
        (uint32_t)(now - s->active_ms) >= UI_SLEEP_MS)
        s->mode = UI_SLEEP;
}
static void overlay(UiState *s, UiMode mode, uint32_t now, uint32_t duration)
{
    if (s->mode == UI_BOOT)
        return;
    s->mode = mode;
    s->overlay_ms = now;
    s->overlay_duration = duration;
}
static void report(UiState *s, unsigned a, const ProtoReport *r, uint32_t now)
{
    if (r->control_id >= 16 || r->control_type < 1 || r->control_type > 5)
        return;
    unsigned t = r->control_type, id = r->control_id;
    if ((t == PROTO_TYPE_KEY || t == PROTO_TYPE_ENC_PUSH) && r->value > 1)
        return;
    if ((t == PROTO_TYPE_POT || t == PROTO_TYPE_FADER) && r->value > 127)
        return;
    if (t == PROTO_TYPE_ENC && r->value == 128)
        return;
    UiModule *m = &s->modules[a];
    m->types |= (uint8_t)(1u << (t - 1u));
    m->seen[t - 1] |= (uint16_t)(1u << id);
    const bool key = t == PROTO_TYPE_KEY || t == PROTO_TYPE_ENC_PUSH;
    s->held_ms = 0;
    if (key) {
        const unsigned bank = t == PROTO_TYPE_ENC_PUSH;
        if (r->value) {
            if (!(m->held[bank] & (1u << id)))
                m->down_at[bank][id] = now;
            m->held[bank] |= (uint16_t)(1u << id);
        } else {
            if (m->held[bank] & (1u << id))
                s->held_ms = now - m->down_at[bank][id];
            m->held[bank] &= (uint16_t)~(1u << id);
        }
    }
    if (t == PROTO_TYPE_ENC) {
        int delta = Proto_EncByteToDelta(r->value);
        int64_t next = (int64_t)m->encoder[id] + delta;
        m->encoder[id] = next > INT32_MAX   ? INT32_MAX
                         : next < INT32_MIN ? INT32_MIN
                                            : (int32_t)next;
        s->delta = (int16_t)delta;
        s->position = m->encoder[id];
        if (delta && s->position && s->position % 12 == 0)
            gain(s, 5);
    }
    s->addr = (uint8_t)a;
    s->control = (uint8_t)id;
    s->type = (uint8_t)t;
    s->value = r->value;
    s->count++;
    m->events++;
    s->has_input = true;
    s->last_ms = s->active_ms = now;
    if ((uint32_t)(now - s->gain_ms) >= 400u) {
        gain(s, 2);
        s->gain_ms = now;
    }
    const char *names[] = {"", "KEY", "POT", "FADER", "ENC", "PUSH"};
    char text[40];
    if (key)
        (void)snprintf(text, sizeof(text), "M%02u %s %02u %s", a, names[t], id,
                       r->value ? "DOWN" : "UP");
    else
        (void)snprintf(text, sizeof(text), "M%02u %s %02u %d", a, names[t], id,
                       t == PROTO_TYPE_ENC ? s->delta : (int)r->value);
    (void)snprintf(s->last_text, sizeof(s->last_text), "%.24s", text);
    s->last_addr = (uint8_t)a;
    Ui_AddLog(s, now, (uint16_t)((a << 8) | (t << 4) | id), text);
    overlay(s,
            key                     ? UI_KEY
            : t == PROTO_TYPE_FADER ? UI_FADER
            : t == PROTO_TYPE_POT   ? UI_POT
                                    : UI_ENCODER,
            now, key ? 1500u : 2200u);
}
void Ui_OnEvent(UiState *s, const PollEvent *e, uint32_t now)
{
    if (e->type == POLL_EVT_SWEEP_DONE) {
        s->sweep_us = e->value;
        return;
    }
    if (e->addr < 1 || e->addr > 16)
        return;
    unsigned a = e->addr;
    UiModule *m = &s->modules[a];
    char text[40];
    if (e->type == POLL_EVT_PRESENT && !m->online) {
        memset(m, 0, sizeof(*m));
        m->online = true;
        m->joined_ms = now;
        s->online_count++;
        if (!(s->progress.rewarded & (1u << (a - 1)))) {
            gain(s, 25);
            s->progress.rewarded |= (uint16_t)(1u << (a - 1));
        }
        s->active_ms = now;
        s->addr = (uint8_t)a;
        s->page = 2;
        s->page_ms = now;
        overlay(s, UI_JOIN, now, 4300);
        (void)snprintf(text, sizeof(text), "M%02u JOINED", a);
        Ui_AddLog(s, now, 0, text);
        if (s->online_count == 16 && !s->progress.quest) {
            s->progress.quest = true;
            s->quest_pending = true;
            gain(s, 100);
            Ui_AddLog(s, now, 0, "QUEST: FULL NETWORK");
        }
    } else if (e->type == POLL_EVT_ABSENT && m->online) {
        m->online = false;
        if (s->has_input && s->last_addr == a) {
            s->has_input = false;
            s->last_text[0] = '\0';
        }
        m->held[0] = m->held[1] = 0;
        s->online_count--;
        s->active_ms = now;
        s->addr = (uint8_t)a;
        s->page = 2;
        s->page_ms = now;
        overlay(s, UI_LEAVE, now, 4600);
        (void)snprintf(text, sizeof(text), "M%02u REMOVED", a);
        Ui_AddLog(s, now, 0, text);
    } else if (e->type == POLL_EVT_REPLY && m->online) {
        for (unsigned i = 0; i < e->n_reports && i < PROTO_MAX_REPORTS; i++)
            report(s, a, &e->reports[i], now);
    } else if (e->type == POLL_EVT_CRC_ERROR || e->type == POLL_EVT_BAD_FRAME) {
        if (e->type == POLL_EVT_CRC_ERROR)
            s->crc_errors++;
        else
            s->bad_frames++;
        if (!s->noise) {
            Ui_AddLog(s, now, 0, "BUS FRAME ERRORS");
            s->active_ms = now;
            if (s->mode == UI_SLEEP)
                s->mode = UI_NONE;
        }
        s->noise = true;
        s->error_ms = now;
    }
}
void Ui_TypeName(uint8_t types, char out[16])
{
    out[0] = '\0';
    const uint8_t bits[] = {1, 4, 2, 24};
    const char *names[] = {"KEY", "FDR", "POT", "ENC"};
    for (unsigned i = 0; i < 4; i++)
        if (types & bits[i]) {
            if (out[0])
                strcat(out, "+");
            strcat(out, names[i]);
        }
    if (!out[0])
        strcpy(out, "UNSEEN");
}
unsigned Ui_SeenCount(const UiModule *m)
{
    uint16_t ids = 0;
    for (unsigned i = 0; i < 5; i++)
        ids |= m->seen[i];
    unsigned count = 0;
    while (ids) {
        count += ids & 1u;
        ids >>= 1;
    }
    return count;
}
