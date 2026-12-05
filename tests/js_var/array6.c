#include <string.h>
#include <stdlib.h>
#include <assert.h>
#include <stdio.h>
#include <limits.h>

#include <setjmp.h>

#define TRUE 1
#define FALSE 0
typedef unsigned char uint8_t;
typedef short int16_t;

#define ARRAY_CREATE(array, init_capacity, init_size) {\
    array = malloc(sizeof(*array)); \
    array->data = malloc((init_capacity) * sizeof(*array->data)); \
    assert(array->data != NULL); \
    array->capacity = init_capacity; \
    array->size = init_size; \
}
#define ARRAY_PUSH(array, item) {\
    if (array->size == array->capacity) {  \
        array->capacity *= 2;  \
        array->data = realloc(array->data, array->capacity * sizeof(*array->data)); \
        assert(array->data != NULL); \
    }  \
    array->data[array->size++] = item; \
}

#define ARRAY_INSERT(array, pos, item) {\
    ARRAY_PUSH(array, item); \
    if (pos < array->size - 1) {\
        memmove(&(array->data[(pos) + 1]), &(array->data[pos]), (array->size - (pos) - 1) * sizeof(*array->data)); \
        array->data[pos] = item; \
    } \
}

int16_t dict_find_pos(const char ** keys, int16_t keys_size, const char * key) {
    int16_t low = 0;
    int16_t high = keys_size - 1;

    if (keys_size == 0 || key == NULL)
        return -1;

    while (low <= high)
    {
        int mid = (low + high) / 2;
        int res = strcmp(keys[mid], key);

        if (res == 0)
            return mid;
        else if (res < 0)
            low = mid + 1;
        else
            high = mid - 1;
    }

    return -1 - low;
}

#define DICT_CREATE(dict, init_capacity) { \
    dict = malloc(sizeof(*dict)); \
    ARRAY_CREATE(dict->index, init_capacity, 0); \
    ARRAY_CREATE(dict->values, init_capacity, 0); \
}

int16_t tmp_dict_pos;
#define DICT_GET(dict, prop, default) ((tmp_dict_pos = dict_find_pos(dict->index->data, dict->index->size, prop)) < 0 ? default : dict->values->data[tmp_dict_pos])

int16_t tmp_dict_pos2;
#define DICT_SET(dict, prop, value) { \
    tmp_dict_pos2 = dict_find_pos(dict->index->data, dict->index->size, prop); \
    if (tmp_dict_pos2 < 0) { \
        tmp_dict_pos2 = -tmp_dict_pos2 - 1; \
        ARRAY_INSERT(dict->index, tmp_dict_pos2, prop); \
        ARRAY_INSERT(dict->values, tmp_dict_pos2, value); \
    } else \
        dict->values->data[tmp_dict_pos2] = value; \
}

#define STR_INT16_T_BUFLEN ((CHAR_BIT * sizeof(int16_t) - 1) / 3 + 2)

enum js_var_type {JS_VAR_NULL, JS_VAR_UNDEFINED, JS_VAR_NAN, JS_VAR_BOOL, JS_VAR_INT16, JS_VAR_STRING, JS_VAR_ARRAY, JS_VAR_DICT};
struct js_var {
    enum js_var_type type;
    int16_t number;
    void *data;
};

struct array_js_var_t {
    int16_t size;
    int16_t capacity;
    struct js_var *data;
};

struct array_string_t {
    int16_t size;
    int16_t capacity;
    const char ** data;
};

struct dict_js_var_t {
    struct array_string_t *index;
    struct array_js_var_t *values;
};

struct js_var js_var_from(enum js_var_type type) {
    struct js_var v;
    v.type = type;
    v.data = NULL;
    return v;
}

struct js_var js_var_from_int16_t(int16_t n) {
    struct js_var v;
    v.type = JS_VAR_INT16;
    v.number = n;
    v.data = NULL;
    return v;
}

struct js_var js_var_from_array(struct array_js_var_t *arr) {
    struct js_var v;
    v.type = JS_VAR_ARRAY;
    v.data = (void *)arr;
    return v;
}

struct js_var js_var_from_dict(struct dict_js_var_t *dict) {
    struct js_var v;
    v.type = JS_VAR_DICT;
    v.data = (void *)dict;
    return v;
}

const char * js_var_to_str(struct js_var v, uint8_t *need_dispose)
{
    char *buf;
    int16_t i;
    *need_dispose = 0;

    if (v.type == JS_VAR_INT16) {
        buf = malloc(STR_INT16_T_BUFLEN);
        assert(buf != NULL);
        *need_dispose = 1;
        sprintf(buf, "%d", v.number);
        return buf;
    } else if (v.type == JS_VAR_BOOL)
        return v.number ? "true" : "false";
    else if (v.type == JS_VAR_STRING)
        return (const char *)v.data;
    else if (v.type == JS_VAR_ARRAY) {
        struct array_js_var_t * arr = (struct array_js_var_t *)v.data;
        uint8_t dispose_elem = 0;
        buf = malloc(1);
        assert(buf != NULL);
        *need_dispose = 1;
        buf[0] = 0;
        for (i = 0; i < arr->size; i++) {
            const char * elem = js_var_to_str(arr->data[i], &dispose_elem);
            buf = realloc(buf, strlen(buf) + strlen(elem) + 1 + (i != 0 ? 1 : 0));
            assert(buf != NULL);
            if (i != 0)
                strcat(buf, ",");
            strcat(buf, elem);
            if (dispose_elem)
                free((void *)elem);
        }
        return buf;
    }
    else if (v.type == JS_VAR_DICT)
        return "[object Object]";
    else if (v.type == JS_VAR_NAN)
        return "NaN";
    else if (v.type == JS_VAR_NULL)
        return "null";
    else if (v.type == JS_VAR_UNDEFINED)
        return "undefined";

    return NULL;
}

int16_t js_var_as_str_len(struct js_var v)
{
    int16_t i;
    int16_t len = 0;
    uint8_t true_len = 4;
    uint8_t false_len = 5;
    uint8_t object_Object_len = 15;
    uint8_t nan_len = 3;
    uint8_t null_len = 4;
    uint8_t undefined_len = 9;

    if (v.type == JS_VAR_INT16) {
        return STR_INT16_T_BUFLEN;
    } else if (v.type == JS_VAR_BOOL)
        return v.number ? true_len : false_len;
    else if (v.type == JS_VAR_STRING)
        return strlen((const char *)v.data);
    else if (v.type == JS_VAR_ARRAY) {
        struct array_js_var_t * arr = (struct array_js_var_t *)v.data;
        for (i = 0; i < arr->size; i++) {
            len += js_var_as_str_len(arr->data[i]);
        }
        return len;
    }
    else if (v.type == JS_VAR_DICT)
        return object_Object_len;
    else if (v.type == JS_VAR_NAN)
        return nan_len;
    else if (v.type == JS_VAR_NULL)
        return null_len;
    else if (v.type == JS_VAR_UNDEFINED)
        return undefined_len;

    return 0;
}

int err_i = 0;
jmp_buf err_jmp[10];
#define TRY { int err_val = setjmp(err_jmp[err_i++]); if (!err_val) {
#define CATCH err_i--; } else {
struct array_string_t * err_defs;
#define THROW(x) do { \
    int err_code = (x); \
    if (err_i <= 0) { \
        if (err_defs != NULL && err_code > 0 && err_code <= err_defs->size && \
            err_defs->data != NULL && err_defs->data[err_code - 1] != NULL) \
            fprintf(stderr, "Uncaught exception: %s\n", err_defs->data[err_code - 1]); \
        else \
            fputs("Uncaught exception.\n", stderr); \
        exit(EXIT_FAILURE); \
    } \
    longjmp(err_jmp[--err_i], err_code); \
} while (0)
#define END_TRY err_defs->size--; } }

static struct js_var arr;
static struct array_js_var_t * tmp_array = NULL;
static struct js_var reversed;
static struct js_var tmp;
static int16_t i;
static int16_t j;
static struct js_var temp;
static int16_t k;
static char * tmp_joined_string;
static const char * tmp_str;
static uint8_t need_dispose;
static int16_t len;

int main(void) {
    ARRAY_CREATE(err_defs, 2, 0);

    arr = js_var_from(JS_VAR_NULL);
    ARRAY_CREATE(tmp_array, 3, 3);
    tmp_array->data[0] = js_var_from_int16_t(5);
    tmp_array->data[1] = js_var_from_int16_t(66);
    tmp_array->data[2] = js_var_from_int16_t(777);
    arr = js_var_from_array(tmp_array);
    switch (arr.type) {
        case JS_VAR_ARRAY:
            i = 0;
            j = ((struct array_js_var_t *)arr.data)->size - 1;
            while (i < j) {
                temp = ((struct array_js_var_t *)arr.data)->data[i];
                ((struct array_js_var_t *)arr.data)->data[i] = ((struct array_js_var_t *)arr.data)->data[j];
                ((struct array_js_var_t *)arr.data)->data[j] = temp;
                i++;
                j--;
            }
            tmp = arr;
            break;
        case JS_VAR_NULL:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of null (reading 'reverse')");
            THROW(err_defs->size);
            break;
        case JS_VAR_UNDEFINED:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of undefined (reading 'reverse')");
            THROW(err_defs->size);
            break;
        default:
            ARRAY_PUSH(err_defs, "TypeError: arr.reverse is not a function.");
            THROW(err_defs->size);
            break;
    }
    reversed = tmp;
    switch (reversed.type) {
        case JS_VAR_ARRAY:
            len = 0;
            for (k = 0; k < ((struct array_js_var_t *)reversed.data)->size; k++)
                len += js_var_as_str_len(((struct array_js_var_t *)reversed.data)->data[k]);
            tmp_joined_string = malloc(((struct array_js_var_t *)reversed.data)->size == 0 ? 1 : len + strlen(" -> ")*(((struct array_js_var_t *)reversed.data)->size-1) + 1);
            assert(tmp_joined_string != NULL);
            ((char *)tmp_joined_string)[0] = '\0';
            for (k = 0; k < ((struct array_js_var_t *)reversed.data)->size; k++) {
                if (k > 0)
                    strcat((char *)tmp_joined_string, " -> ");
                strcat((char *)tmp_joined_string, tmp_str = js_var_to_str(((struct array_js_var_t *)reversed.data)->data[k], &need_dispose));
                if (need_dispose)
                    free((void *)tmp_str);
            }
            break;
        case JS_VAR_NULL:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of null (reading 'join')");
            THROW(err_defs->size);
            break;
        case JS_VAR_UNDEFINED:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of undefined (reading 'join')");
            THROW(err_defs->size);
            break;
        default:
            ARRAY_PUSH(err_defs, "TypeError: reversed.join is not a function.");
            THROW(err_defs->size);
            break;
    }
    printf("%s\n", tmp_joined_string);
    free(tmp_array->data);
    free(tmp_array);
    free((char *)tmp_joined_string);

    return 0;
}
