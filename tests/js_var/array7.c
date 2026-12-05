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

void str_int16_t_cat(char *str, int16_t num) {
    char numstr[STR_INT16_T_BUFLEN];
    sprintf(numstr, "%d", num);
    strcat(str, numstr);
}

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

struct array_pointer_t {
    int16_t size;
    int16_t capacity;
    void ** data;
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

struct js_var js_var_from_uint8_t(uint8_t b) {
    struct js_var v;
    v.type = JS_VAR_BOOL;
    v.number = b;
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

struct js_var js_var_from_str(const char *s) {
    struct js_var v;
    v.type = JS_VAR_STRING;
    v.data = (void *)s;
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

struct array_pointer_t * js_var_log_circular;
void js_var_log(const char *prefix, struct js_var v, const char *postfix, uint8_t is_quoted, uint8_t is_recursive)
{
    int16_t i;
    uint8_t need_dispose = 0;
    const char *tmp;

    if (!is_recursive)
        js_var_log_circular->size = 0;
    if (v.type == JS_VAR_ARRAY || v.type == JS_VAR_DICT) {
        for (i = 0; i < js_var_log_circular->size; i++) {
            if (js_var_log_circular->data[i] == v.data) {
                printf("(circular)");
                return;
            }
        }
        ARRAY_PUSH(js_var_log_circular, v.data);
    }

    if (v.type == JS_VAR_ARRAY) {
        printf("%s[ ", prefix);
        for (i = 0; i < ((struct array_js_var_t *)v.data)->size; i++) {
            if (i != 0)
                printf(", ");
            js_var_log("", ((struct array_js_var_t *)v.data)->data[i], "", TRUE, TRUE);
        }
        printf(" ]%s", postfix);
    } else if (v.type == JS_VAR_DICT) {
        printf("%s{ ", prefix);
        for (i = 0; i < ((struct dict_js_var_t *)v.data)->index->size; i++) {
            if (i != 0)
                printf(", ");
            printf("\"%s\": ", ((struct dict_js_var_t *)v.data)->index->data[i]);
            js_var_log("", ((struct dict_js_var_t *)v.data)->values->data[i], "", TRUE, TRUE);
        }
        printf(" }%s", postfix);
    } else {
        printf(is_quoted && v.type == JS_VAR_STRING ? "%s\"%s\"%s" : "%s%s%s", prefix, tmp = js_var_to_str(v, &need_dispose), postfix);
        if (need_dispose)
            free((void *)tmp);
    }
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

static struct js_var arr1;
static struct array_js_var_t * tmp_array = NULL;
static struct js_var arr2[2];
static struct dict_js_var_t * tmp_obj = NULL;
static struct js_var tmp_result;
static struct js_var tmp_array_2;
static struct array_js_var_t * concat_array = NULL;
static int16_t i;
static int16_t j;
static int16_t k;
static char * concat_string = NULL;
static char * tmp_str;
static int16_t l;
static const char * tmp;
static uint8_t need_dispose;
static int16_t m;
static int16_t len;

int main(void) {
    ARRAY_CREATE(err_defs, 2, 0);

    ARRAY_CREATE(js_var_log_circular, 4, 0);

    arr1 = js_var_from(JS_VAR_NULL);
    ARRAY_CREATE(tmp_array, 3, 3);
    tmp_array->data[0] = js_var_from_int16_t(5);
    tmp_array->data[1] = js_var_from_int16_t(66);
    tmp_array->data[2] = js_var_from_int16_t(777);
    arr1 = js_var_from_array(tmp_array);
    DICT_CREATE(tmp_obj, 4);
    DICT_SET(tmp_obj, "world", js_var_from_uint8_t(TRUE));
    arr2[0] = js_var_from_str("hello");
    arr2[1] = js_var_from_dict(tmp_obj);
    switch (arr1.type) {
        case JS_VAR_STRING:
            len = 2;
            for (m = 0; m < 2; m++) {
                len += strlen(tmp = js_var_to_str(arr2[m], &need_dispose));
                if (need_dispose)
                    free((void *)tmp);
            }
            tmp_str = malloc(len);
            assert(tmp_str != NULL);
            tmp_str[0] = '\0';
            for (l = 0; l < 2; l++) {
                if (l != 0)
                    strcat(tmp_str, ",");
                strcat(tmp_str, (tmp = js_var_to_str(arr2[l], &need_dispose)));
                if (need_dispose)
                    free((void *)tmp);
            }
            concat_string = malloc(strlen(((const char *)arr1.data))+strlen(tmp_str) + 1);
            assert(concat_string != NULL);
            ((char *)concat_string)[0] = '\0';
            strcat((char *)concat_string, ((const char *)arr1.data));
            strcat((char *)concat_string, tmp_str);
            free((void *)tmp_str);
            tmp_array_2 = js_var_from_str(concat_string);
            break;
        case JS_VAR_ARRAY:
            ARRAY_CREATE(concat_array, ((struct array_js_var_t *)arr1.data)->size+2, 0);
            concat_array->size = concat_array->capacity;
            i = 0;
            for (j = 0; j < ((struct array_js_var_t *)arr1.data)->size; j++)
                concat_array->data[i++] = ((struct array_js_var_t *)arr1.data)->data[j];
            for (k = 0; k < 2; k++)
                concat_array->data[i++] = arr2[k];
            tmp_array_2 = js_var_from_array(concat_array);
            break;
        case JS_VAR_NULL:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of null (reading 'concat')");
            THROW(err_defs->size);
            break;
        case JS_VAR_UNDEFINED:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of undefined (reading 'concat')");
            THROW(err_defs->size);
            break;
        default:
            ARRAY_PUSH(err_defs, "TypeError: arr1.concat is not a function.");
            THROW(err_defs->size);
            break;
    }
    tmp_result = tmp_array_2;
    js_var_log("", tmp_result, "\n", FALSE, FALSE);
    free(tmp_array->data);
    free(tmp_array);
    free(tmp_obj->index->data);
    free(tmp_obj->index);
    free(tmp_obj->values->data);
    free(tmp_obj->values);
    free(tmp_obj);
    if (tmp_array_2.type == JS_VAR_ARRAY && tmp_array_2.data != NULL) {
        free(((struct array_js_var_t *)tmp_array_2.data)->data);
        free(tmp_array_2.data);
    } else if (tmp_array_2.type == JS_VAR_DICT && tmp_array_2.data != NULL) {
        free(((struct dict_js_var_t *)tmp_array_2.data)->index->data);
        free(((struct dict_js_var_t *)tmp_array_2.data)->index);
        free(((struct dict_js_var_t *)tmp_array_2.data)->values->data);
        free(((struct dict_js_var_t *)tmp_array_2.data)->values);
        free(tmp_array_2.data);
    } else if (tmp_array_2.type == JS_VAR_STRING)
        free(tmp_array_2.data);

    return 0;
}
