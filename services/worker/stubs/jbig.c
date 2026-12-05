/*
 * A stand-in for JBIG-KIT (libjbig.so.0), which is GPL and so may not be in the worker image
 * (charter rule 3). Debian's libtiff is linked against it for one rare case: a TIFF picture whose
 * pixels are JBIG-compressed (old fax scans). With this stand-in libtiff still loads, and such a
 * picture fails to decode, as any picture in a format we cannot read does; every other TIFF is
 * unaffected. Writing a JBIG TIFF is not supported either: the three encoder functions do
 * nothing, and neither converter ever writes one. Written from the ten function names libtiff
 * imports; no JBIG-KIT code is used.
 */
#include <stddef.h>

/* Any value but 0 (JBG_EOK) tells libtiff the data could not be decoded. */
#define NOT_SUPPORTED 0x70

void jbg_dec_init(void *state) { (void)state; }
int jbg_dec_in(void *state, unsigned char *data, size_t len, size_t *count) {
  (void)state; (void)data; (void)len;
  if (count) *count = 0;
  return NOT_SUPPORTED;
}
unsigned long jbg_dec_getsize(const void *state) { (void)state; return 0; }
unsigned char *jbg_dec_getimage(const void *state, int plane) { (void)state; (void)plane; return NULL; }
void jbg_dec_free(void *state) { (void)state; }
int jbg_newlen(unsigned char *data, size_t len) { (void)data; (void)len; return NOT_SUPPORTED; }
const char *jbg_strerror(int code) { (void)code; return "JBIG pictures are not supported"; }
void jbg_enc_init(void *state, unsigned long x, unsigned long y, int planes, unsigned char **p,
                  void (*out)(unsigned char *, size_t, void *), void *file) {
  (void)state; (void)x; (void)y; (void)planes; (void)p; (void)out; (void)file;
}
void jbg_enc_out(void *state) { (void)state; }
void jbg_enc_free(void *state) { (void)state; }
