/*
 * Finds Solana addresses with a chosen ending.
 *
 * It walks points P = C + n*G from a public starting point and prints n when the
 * address of P, or of its mirror -P, ends the right way. It never sees a private key:
 * the caller adds n to its own secret afterwards. See server/vanity.ts.
 *
 * usage: grind <x hex> <y hex> <suffix> <how many> [percent of a core]     (coordinates little-endian)
 * prints n. The caller works out which of the two mirrors it was.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <time.h>
#include <unistd.h>
typedef unsigned __int128 u128; typedef uint64_t u64; typedef struct { u64 v[5]; } fe;
#define M51 ((1ULL<<51)-1)
static const char *B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

static inline fe carry(u128 *t){ fe r; u64 c;
  t[1]+=(u64)(t[0]>>51); r.v[0]=(u64)t[0]&M51; t[2]+=(u64)(t[1]>>51); r.v[1]=(u64)t[1]&M51; t[3]+=(u64)(t[2]>>51); r.v[2]=(u64)t[2]&M51;
  t[4]+=(u64)(t[3]>>51); r.v[3]=(u64)t[3]&M51; c=(u64)(t[4]>>51); r.v[4]=(u64)t[4]&M51; r.v[0]+=c*19; r.v[1]+=r.v[0]>>51; r.v[0]&=M51; return r; }
static inline fe mul(const fe *a,const fe *b){ const u64*x=a->v,*y=b->v; u64 y1=y[1]*19,y2=y[2]*19,y3=y[3]*19,y4=y[4]*19; u128 t[5];
  t[0]=(u128)x[0]*y[0]+(u128)x[1]*y4+(u128)x[2]*y3+(u128)x[3]*y2+(u128)x[4]*y1;
  t[1]=(u128)x[0]*y[1]+(u128)x[1]*y[0]+(u128)x[2]*y4+(u128)x[3]*y3+(u128)x[4]*y2;
  t[2]=(u128)x[0]*y[2]+(u128)x[1]*y[1]+(u128)x[2]*y[0]+(u128)x[3]*y4+(u128)x[4]*y3;
  t[3]=(u128)x[0]*y[3]+(u128)x[1]*y[2]+(u128)x[2]*y[1]+(u128)x[3]*y[0]+(u128)x[4]*y4;
  t[4]=(u128)x[0]*y[4]+(u128)x[1]*y[3]+(u128)x[2]*y[2]+(u128)x[3]*y[1]+(u128)x[4]*y[0]; return carry(t); }
static inline fe add(const fe*a,const fe*b){ fe r; for(int i=0;i<5;i++) r.v[i]=a->v[i]+b->v[i]; return r; }
/* adds 4p first so limbs stay positive */
static inline fe sub(const fe*a,const fe*b){ fe r; r.v[0]=a->v[0]+0x1FFFFFFFFFFFB4ULL-b->v[0]; for(int i=1;i<5;i++) r.v[i]=a->v[i]+0x1FFFFFFFFFFFFCULL-b->v[i];
  u64 c=r.v[0]>>51; r.v[0]&=M51; for(int i=1;i<5;i++){ r.v[i]+=c; c=r.v[i]>>51; r.v[i]&=M51; } r.v[0]+=c*19; return r; }
static const fe ONE={{1,0,0,0,0}};
static fe inv(fe z){ /* z^(p-2) */ fe r=ONE; for(int i=254;i>=0;i--){ r=mul(&r,&r); if(!(i==4||i==2)) r=mul(&r,&z); } return r; }
static void words(const fe*a,u64 w[4]){ fe t=*a; for(int k=0;k<2;k++){ u64 c=0; for(int i=0;i<5;i++){ t.v[i]+=c; c=t.v[i]>>51; t.v[i]&=M51; } t.v[0]+=c*19; }
  u64 q=(t.v[0]+19)>>51; for(int i=1;i<5;i++) q=(t.v[i]+q)>>51; t.v[0]+=19*q; for(int i=0;i<4;i++){ t.v[i+1]+=t.v[i]>>51; t.v[i]&=M51; } t.v[4]&=M51;
  w[0]=t.v[0]|t.v[1]<<51; w[1]=t.v[1]>>13|t.v[2]<<38; w[2]=t.v[2]>>26|t.v[3]<<25; w[3]=t.v[3]>>39|t.v[4]<<12; }
static fe parse(const char*h){ unsigned char b[32]; for(int i=0;i<32;i++){ unsigned x; if(sscanf(h+2*i,"%2x",&x)!=1) exit(2); b[i]=x; } u64 w[4]; memcpy(w,b,32);
  fe r={{w[0]&M51,(w[0]>>51|w[1]<<13)&M51,(w[1]>>38|w[2]<<26)&M51,(w[2]>>25|w[3]<<39)&M51,(w[3]>>12)&M51}}; return r; }
static fe D;
typedef struct { fe x,y; } pt;
static pt padd(const pt*a,const pt*b){ fe A=mul(&a->x,&b->y),B=mul(&a->y,&b->x),C=mul(&a->y,&b->y),E=mul(&a->x,&b->x),e=mul(&A,&B); e=mul(&e,&D);
  fe p=add(&ONE,&e),m=sub(&ONE,&e),pm=mul(&p,&m),i=inv(pm),ip=mul(&i,&m),im=mul(&i,&p),nx=add(&A,&B),ny=add(&C,&E); pt r={mul(&nx,&ip),mul(&ny,&im)}; return r; }

#define H 1024
static pt T[H+1]; static fe DXY[H+1],e[H+1],A[H+1],B[H+1],pre[H+2];
static u64 pw[4]; static u64 MOD; static int slen; static char suf[16]; static unsigned char ok2[3364];
static int matches(u64 r){ for(int i=slen-1;i>=0;i--){ if(tolower(B58[r%58])!=tolower(suf[i])) return 0; r/=58; } return 1; }
static u64 found=0,want; 
static inline void check(const fe*y,long long n){ u64 w[4]; words(y,w); u64 a=__builtin_bswap64(w[0]),b=__builtin_bswap64(w[1]),c=__builtin_bswap64(w[2]),d=__builtin_bswap64(w[3]);
  /* 2^64 = 2112 mod 58^2, so the last two characters come cheaply and reject almost everything */
  static const u64 R=(((u64)-1)%3364+1)%3364; u64 q=((((a%3364)*R+b%3364)%3364*R+c%3364)%3364*R+d%3364)%3364;
  for(int s=0;s<2;s++){ u64 k=q+(s?128:0); if(k>=3364)k-=3364; if(!ok2[k]) continue;
    u128 t=(u128)(a%MOD)*pw[0]+(u128)(b%MOD)*pw[1]+(u128)(c%MOD)*pw[2]+d%MOD+(s?128:0); if(matches((u64)(t%MOD))){ printf("%lld\n",n); fflush(stdout); if(++found>=want) exit(0); } } }

int main(int argc,char**argv){ if(argc<5) return 2; slen=strlen(argv[3]); if(slen<2||slen>8) return 2; strcpy(suf,argv[3]); want=strtoull(argv[4],0,10);
  MOD=1; for(int i=0;i<slen;i++) MOD*=58; u64 R=(u64)(((u128)1<<64)%MOD); pw[2]=R; pw[1]=(u128)R*R%MOD; pw[0]=(u128)pw[1]*R%MOD;
  for(int i=0;i<3364;i++) ok2[i]=tolower(B58[i%58])==tolower(suf[slen-1])&&tolower(B58[i/58])==tolower(suf[slen-2]);
  D=parse("a3785913ca4deb75abd841414d0a700098e879777940c78c73fe6f2bee6c0352");
  pt G={parse("1ad5258f602d56c9b2a7259560c72c695cdcd6fd31e2a4c0fe536ecdd3366921"),parse("5866666666666666666666666666666666666666666666666666666666666666")};
  T[1]=G; for(int i=2;i<=H;i++) T[i]=padd(&T[i-1],&G); for(int i=1;i<=H;i++){ DXY[i]=mul(&T[i].x,&T[i].y); DXY[i]=mul(&DXY[i],&D); }
  pt step=padd(&T[H],&T[H]); step=padd(&step,&G); pt C={parse(argv[1]),parse(argv[2])};
  int pct=argc>5?atoi(argv[5]):100; struct timespec t0,t1; clock_gettime(CLOCK_MONOTONIC,&t0); int spin=0;
  for(long long base=0;;base+=2*H+1){
    /* works in short bursts, so a small server keeps time for its visitors */
    if(pct>0&&pct<100&&++spin==50){ clock_gettime(CLOCK_MONOTONIC,&t1); double us=(t1.tv_sec-t0.tv_sec)*1e6+(t1.tv_nsec-t0.tv_nsec)/1e3; usleep((useconds_t)(us*(100-pct)/pct)); clock_gettime(CLOCK_MONOTONIC,&t0); spin=0; }
    fe cxy=mul(&C.x,&C.y); pre[0]=ONE;
    /* y(C+iG) = (A+B)/(1-e), y(C-iG) = (A-B)/(1+e); both share one inverse of 1-e^2 */
    for(int i=1;i<=H;i++){ A[i]=mul(&C.y,&T[i].y); B[i]=mul(&C.x,&T[i].x); e[i]=mul(&cxy,&DXY[i]); fe q=mul(&e[i],&e[i]); q=sub(&ONE,&q); pre[i]=mul(&pre[i-1],&q); }
    fe z=inv(pre[H]); check(&C.y,base);
    for(int i=H;i>=1;i--){ fe iv=mul(&z,&pre[i-1]),q=mul(&e[i],&e[i]); q=sub(&ONE,&q); z=mul(&z,&q); fe p=add(&ONE,&e[i]),m=sub(&ONE,&e[i]),s=add(&A[i],&B[i]),t=sub(&A[i],&B[i]);
      fe y1=mul(&s,&p); y1=mul(&y1,&iv); fe y2=mul(&t,&m); y2=mul(&y2,&iv); check(&y1,base+i); check(&y2,base-i); }
    C=padd(&C,&step); }
}
