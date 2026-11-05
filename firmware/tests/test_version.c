/* Smoke test: firmware/VERSION is MAJOR.MINOR.PATCH and matches the numbers
 * CMake passed alongside it. */
#include <stddef.h>

#include "unity.h"

/* Parses "a.b.c" (decimal, each part 0-999) into parts[3]. Returns 1 on success. */
static int parse_version(const char *text, unsigned parts[3])
{
    size_t index = 0;
    unsigned digits = 0;
    parts[0] = parts[1] = parts[2] = 0;

    for (const char *p = text; *p != '\0'; p++) {
        if (*p >= '0' && *p <= '9') {
            if (digits == 3) {
                return 0;
            }
            parts[index] = parts[index] * 10u + (unsigned)(*p - '0');
            digits++;
        } else if (*p == '.' && digits > 0 && index < 2) {
            index++;
            digits = 0;
        } else {
            return 0;
        }
    }
    return index == 2 && digits > 0;
}

void setUp(void)
{
}

void tearDown(void)
{
}

static void test_version_string_has_three_numbers(void)
{
    unsigned parts[3];
    TEST_ASSERT_TRUE(parse_version(FW_VERSION_STR, parts));
    TEST_ASSERT_EQUAL_UINT(FW_VERSION_MAJOR, parts[0]);
    TEST_ASSERT_EQUAL_UINT(FW_VERSION_MINOR, parts[1]);
    TEST_ASSERT_EQUAL_UINT(FW_VERSION_PATCH, parts[2]);
}

static void test_parser_rejects_malformed_versions(void)
{
    unsigned parts[3];
    TEST_ASSERT_FALSE(parse_version("", parts));
    TEST_ASSERT_FALSE(parse_version("1.2", parts));
    TEST_ASSERT_FALSE(parse_version("1.2.3.4", parts));
    TEST_ASSERT_FALSE(parse_version("1..3", parts));
    TEST_ASSERT_FALSE(parse_version("1.2.", parts));
    TEST_ASSERT_FALSE(parse_version("v1.2.3", parts));
    TEST_ASSERT_FALSE(parse_version("1.2.1000", parts));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_version_string_has_three_numbers);
    RUN_TEST(test_parser_rejects_malformed_versions);
    return UNITY_END();
}
