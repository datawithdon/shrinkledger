// Synthetic receipts (made up for testing; no real transaction, place,
// phone number or store number). Layouts follow
// the common Canadian patterns: Loblaw-banner, Walmart, Costco, a Quebec
// French receipt, and an OCR-noisy photo.

export const LOBLAW = `
NO FRILLS
NO FRILLS #0000
123 SAMPLE ST, ANYTOWN
(555) 555-0100
11/14/2026 18:42  REG 04  TRN 1182

21 GROCERY
     PC CHIPS SEA SALT 235G         3.49 HMRJ
     NN PEANUT BUTTER 1KG           5.99 MRJ
       PRICE REDUCTION              1.00-
     PC COFFEE MED ROAST 930G
       2 @ $14.99                  29.98 MRJ
     LIBERTE GREEK YOGURT 750G      6.49 MRJ
27 PRODUCE
     BANANAS
       1.234 kg @ $1.52/kg          1.88 MRJ
     RED PEPPERS 4088
       0.512 kg @ $8.80/kg          4.51 MRJ
     ENVIRO FEE                     0.10 H
     BOTTLE DEPOSIT                 0.10
SUBTOTAL                           51.54
H=HST 13% 0.10 @ 13.000%            0.01
TOTAL                              51.55
DEBIT TEND                         51.55
CHANGE DUE                          0.00
PC OPTIMUM POINTS EARNED          500
NUMBER OF ITEMS SOLD 7
`;

export const WALMART = `
Walmart
Supercentre
Give us feedback @ survey.walmart.ca
ST# 0000 OP# 000 TE# 00 TR# 00000
GV 2% MILK 4L  062891000088 F    5.97 J
OREO ORIGINAL  066721020802 F    4.47 J
BANANAS        000000040110 K
 1.21 lb @ 1 lb /0.66            0.80 N
KD ORIGINAL    068100058925 F    1.47 J
                     SUBTOTAL   12.71
                     TOTAL      12.71
VISA TEND                       12.71
ACCOUNT # ************0000
APPROVAL # 000000
11/02/26     14:51:07
# ITEMS SOLD 4
`;

export const COSTCO = `
COSTCO WHOLESALE
WAREHOUSE #000
E 1234567 KS WATER 40X500ML      3.99 A
E 7654321 KS PB 2X1KG           11.49 A
  1234567 TPD/7654321            2.00-
E 1111222 BANANAS 1.36KG         2.29
SUBTOTAL                        15.77
TOTAL TAX                        0.00
**** TOTAL                      15.77
2026/10/21 11:03
`;

export const METRO_FR = `
METRO
1234 RUE EXEMPLE
14 NOV. 2026 10:12
LAIT 2% NATREL 2L                5,29
CAFE SELECTION 340G              7,99 FP
  RABAIS                         1,50-
3 @ 1,29
CONCOMBRE ANGLAIS                3,87
SOUS-TOTAL                      15,65
TPS                              0,00
TVQ                              0,00
TOTAL                           15,65
INTERAC                         15,65
`;

// The Loblaw receipt as a phone photo might come out of OCR: O for 0, a
// smudged line, a dropped decimal point.
export const NOISY = `
NO FRlLLS
11/14/2026 18:42
PC CHIPS SEA SALT 235G 3.4O HMRJ
NN PEANUT BUTTER 1KG 5,99 MRJ
PRICE REDUCTION 1.OO-
LIBERTE GREEK YOGURT 750G 6.49 MRJ
~~ .. ,
SUBTOTAL 14.88
TOTAL 14.88
`;
