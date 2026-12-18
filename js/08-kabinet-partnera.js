
/* ================= КАБИНЕТ ПАРТНЁРА (вход по QR-ссылке ?p=НОМЕР) ================= */
// логотип кабинета партнёра — одна копия на файл; раньше та же картинка на 20 КБ
// была вставлена четырьмя копиями подряд, это 61 КБ лишнего веса у каждого открытия
const PCAB_LOGO_SRC='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAksAAABaCAYAAACoqBIVAAA9XUlEQVR42u19f1BT17r2IvJjhxDb0LGcfAVFpqXEQUft0N6Lt9yjImeuUePUobQYLEJGQY5SB4d6S8emTjlX/WQs7UHULyCFmIoMnUZNzwyK9qRXzq2MxQGHIDqIgDeHOhLrziYbUfj+IK8ut0F+7Z3sDfuZYRDZZO+111rveta73vd5/dr/lzwcrggokMsIB0nRCrmMcCARzwF/NyRFKxBCSHxX06M/RfDr3Yp9I0Kc4+K74xv8wxUBBc6BYfXXlY0rjte2oK8rG9GOTXEZ+EVfVzaWI4Se+3/8d0LAaO0aD47XtiCEUMbXlY3lzoHhC8pQqVEcWN6Dsfq64sK5yxQbn3Xyu/rHOPGVywhHsCx9Vj9V8ThDVxXI1jOXG9IeZuiqAssNaQ+9PU483YvNtjHbSVK0wnz2NtqS8V8P5DLCMZV74c8t1LnF5nj1JVaseluGEELalDcdQuuPqY7D8Yx5X70LrtrlaQ7yndB5Y66VG9Ie+v1236U1/fCr/qjpapS4JI8P7edzJNBRIlGaPjsntvvS12PDV/cXPUvTf+OiTXmTd7bPF88zXceqvc+lBYcAnKT4mkT5+l37/XZ/5KVEJ5YMiWZg/Ehd+0bb1rR3/xIS5GcRGiMXKrHZ9eX330x40vf+/grz/5RhL91T/p+w/0hdv1QfEuRnkcsIx8btx03KsJfujffzlGEv3fP02fg94Pp34mLpzRsW5nlznHgi8/j7e9Gz48/v6Xrm7w5+9t720fporPt4+jz4uxPfbE6FhVmI43bXl99/Y+/9/RW8fcz3wRxH4xmDk14APdzb0zXw/3PnRsgQQmjVihg6XBFQ4GncGquvKzRr5iG+bBzx52GO+YmOy9HeFYxNIBS+aPdkbOF4cfCz97bzmQzi5M05MKyuOXttRVdXN6eepYOfvbfdr9818jJEssQOYRLJEjeT41j1lUY2vZ+qSIIyGzLl9j6X9mjVz582tXRH2DppGRfPr4okqJUJi2o2b1iYxzz+48qQOAeG1ff7H8Wfu9BG1Fubk7loW/v5HIlGV0aaDZlykqIV2twTXWzeRxVJUEcOpGaHBPlZcnNrKDjO5DPgOBchhDS6MpKrMeVNqCIJCiGEoubPeTBr+NH3Bz97b7u9z6WFjQZfNlP4d7bHoidsTV3ckbp+qR4PyfAGisov3fTWSdDW1MUdq5MW1Y1Glr3dv/gz2PtGTsWsDW1h3uhryWR37CIQKq9ujj5a9fOnzoFhtVxGOESixA24fK8hQX6WrWnv/iUhPqaXq3s0tTqk9dbmZLmMcNj7XFrm5GebKMllhCMkyM+iCpdvq7c2Jze1OqRctCs6sWQICCcXfYQbQIgREdK4nQ5ECdph66RltZb2sNM/2XOiE0uGsvJNpUUG6yVbD3mYpGgFSdEKY/V1BXPn7237YO9zab849ONert893e8aystY9vr9/kfx0H6hjc/x4KjpatS5C22Ec2BYjfett9uK34+kaIW9z6WtOXttxVHT1Shv9DVCCEnEpXjyIIKlEtOZGzFHq37+dDpPGD7sHPFBy9oi0EMedg4Mq0OC/Cyp65fq1csj7FyNE1snLdPoysj7/Y/iwfBwuWj0OAYLNboysqnVISWCpazP8/bzOZL28zkS8DBwMe5VkQSlDJUaoV1C2IyAV0lIiS8TGcf4BkCfm7Rgt/5U2p6v6q7JZYRDs2YeQgihsFezHjAXN2894/3+R/E3Oh3p3ngX0YklQ8e+vaiBsem15A2S8qqHtd7anHy//1E8Qgjl5tZQ3p6LzPnvHBhWK0OlxnprczLba8KLIJIlFmA6cyNmz1d11+BnrjMVZhq4IheqcPk2+HdIkJ9ly0fLzXDkwAXMhkz5sW8vasDwsLGQ4Ds98FjZ+1zaY99e1JgNmXIuiBKQAZKiFSFBfhau+gehkRgUIW5AuI6h4ANxik4sGbJ10jLLxW5ldGLJ0J6v6q7Z+1zafqriMXhOvRHzgm9Sf6xrTjIbMuXeeg8dt+7OxtvqC68L17B10rLd+lNpzoFhdXFxsoz5zr2N+/2P4uGImyv7JpIlDmG52K0EwlRuSHsILmkRUwfEBLA5McB1C54LuYxwhCsCCo4cSM1WRRIUFzuW6MSSIcvFbmV17T/+CEdXTEPLxsJxoPTc/lpLexgXcYjt53MkW1MXd+DxV7j3hy3g719Ix9vBsvRZCD0bJDtTUGtpD8vKN5V+XdlYbu9zaaHvuF5YzWdvI4RGvKnWhrYwb8bfgseYeUw13WDrpGXKUKkR2unN9uJhC86BYfVu/ak0bx9xkyT1UCRLLBOmIoP1EknRClyXRHwzU58sbH8meJAg1gImpDJUatynf79qyQKFiysXrz43aYHph1/1+M57soSA6aL+4tCPey0Xu5VcHb0VlV+6mbp+qZ6Z/SSOcxFEsFTS1OqQ/rXycrrph1/1+ELHpW3YkvFfDxBCaLf+VBpX8XnjIRJyGeHIza2huCb3crnMJycX0YklQ2C3mFng3sLRqp8/9VUs4IQNqjfPCLkGF22BIzlR5VsYwMkGBA6GKwIKgDBxZXSOmq5GHa9tKXIODKun4sLHg2qPVV9p5NKjodGVkSC3wHxOcZyLAMKE0Ehg8J6v6q7B+OZqfMhlhKOfqnh8vLalCL+/t9eRnYWn79h6yMNCTESYCPIylr3uzRhC3Kt0vLalyHTmRoyv2u4/0d14QvziXoQQCvAPtAq50wcfPUyAf7Odemi52K3suHWiy97nyob0WlFoTxjA+qvAbMjcxlX6N93vGqq3NievWhFDhwQFTHqXBuKAx2tbio6arkZxdfS2s/D0nfzsVZ+I41nEROwgQuf252evQgghI1MDaaoADS57n0t7oPTcn9zJDD4hiJaL3cpwZXPSdN84RCeWDKkiCarHMVhFUnQB3g9c3A8Cynscg4X11uZkX7Z9QmQpRCo5szpp0X2oJSf0jodMnryMZQ62M4dsnbTsQOm5/Xs/TrKIO29hAO8jbDdTY+u8nM6FgYXASWPxxgKQ7R/vOMF3XD2OwcK/VrL/jECUNLoyMj97lUj8RUyKMP32z5OrEUJGNhdU3BN7vLZlhfvo2adttTa0hcGa4smmTBcw7RaX9yo3pD2097m0WfmmNF+R4UmRJadraG24ImCuc2BYbe9zIWWo1CjUzK9yQ9pDZajUCPEqPY7BKjjzZoswgYeJpOi5ImESBsAIm8/eBsKU90vjNeLEN5tTufDa2DppmTZ3xAsJ43E8pSTgdz2OwcLd+lNpdL9riIsjCBCdNBsyUYauKlAkSiImikZb/we7vvz+3uc7V+9hyw7iAb++9jjgc9n0w6/6LSlvWXJzayjIHJuOsHXSMne4SexoG86p2mDo4z1f1e3nSgKFM7IUIpWccTfAgpMOIS+M0CEvB/s3wLEL2x0DuhCi2eQ/PAUsH9n3Yc6rf3jljuViN2eGJyvfVEpS9JieG9yQwI7LnULL+nOB8rixeKRIrjblTYeQ57sI3+FGpyO9xzE4C5Sg2VhMEUKo5uy1FXwR/6T7XUPWhraw1PVL1eWGNKOvi+1yDcvFbuX8iJai5DWxF6DsC9s2uMhgvXSoYN1rfKgwIpnMQJ0uatX4wlR/rstCUrTCbMiUc5kJJWJqxsgXY8M5MKzOz171CVeilUCYIJPyRereuNzA0aqfP+VSUwYv0SLU+mwi+IGmVof02LcXNRDwzSQ9E52bchnhMJ+9jfjiVULoaTYgZIyx5WnhM+qtzcnKUKnR3ufSms/enlJWLFMzDgK6+UCU5HJZoGQyAxXc8dPJk4AHHh45kJrNBmFi/r2YXi1MMq0MlRqVoVLj3o+TYrnSYEJoJJPyeG1LEWjUeDImkLF3rPpKoz43aQFXhgS0lPD7iiNCxFSIhOVit7Lm7LUVbNhCkqIVV25ev8aWV4mtOU0ESyVHTVejehyDhXhVh+msv6TRlZEhQX4WbcqbDtC8miwgrEcuIxzeVugeC5M+appujBkWxgxdVaAyVGoEwtR+PkfUoprhhAmhpyn6bBHpsXZqsClhPgsc6eZlLHudq8y3OFXwSdBSwr/E0SBiqoSk3tqcPJVamjAP5TLC0XHr7mw+ngDQ/a4nZVCm63rJJEza3BNdoC84FY9huSHtoXNgWO0LhW7OyNJ0XRghJgMIk0ZXRoqESYQ25U0HFKg9ciA1u6thlz8Xhhp2avY+l5ZZWgC8XNGJJUNcSgQc2fdhDsTYiV4l/hIPoYUKQAZozdlrKyYzpkiKVmjWzEMkRSt2Fp6+w2ZsKZuaauBFY2q4TefxaOukZceqrzROtUi4vc+l5Tq8YLLwF82OZ4CHyd7nQggh0mzIlPDh7FSE74AZAouthzy8W3/KxUWWhttQkMbijXPB6PQ4BgtV4fJt0YklQ1xkvuFaSni8luhR4ie4EkyFYy2usivBu4Qf8Y53jOHXaXRls9l8voT4mF6E2NPbA6HKHsegmaTogpkguXHUdDUqL2OZAydMY7WXmflWZLB+ypc4JZEsjRO4h8ne50JR8+fcOVSwTiRMPt6Z+vL+uAEgKbpgZcIiAqHmZLazcaITS4aaWh1D2twTXUcOpGYjNFL01+2aRlxJBGz5aHkVeJREksQ/bE1d3LE6aVHdy8H+DfXnuizalDcdbNagXLlqrrrm7LUVvzReI5wuYq3ZkCln297B2J2ICjSzNlhWvqmUTc0dVSRBpa5fqg/wD1zBlqYaeJfmR7QRmzcsRBPRUBMqQJOtxzFYhRDaNhECzAeFbpEsTRHBsvRZQJg6bo0sVkLxgEx05yZiwoQpb8emuAwuCDQcWRwoPbd/y0fLzRpdWSlXSuJEsFSCaymJ8gD8RIB/oBVS7yE7keUsRSNCyOjWnbuPOPKo2zpp2a4vv//m852r9+Tm1lDjHW/OgWE1SAWwKZWxMmFRDUIIbd6wMK/eyu7mp97anJy8JvaCZs08y3S3x7DJ260/lQbetBcRX/y4jk96WSJZmiT6qYrH+JFcVr6plC+6HmOxdSZzn8pZsvnsbcRmqYLpQJggVTZr93cnG239H3BxrxFh01MvVK+d7JEJ3e8aWrJA4TIbMuUwPoqLk2UiWeIXoH93bIrL2LHpaRwZ27EwkMnknuPbSIou0CLEyQbxRqcjXS4jtpMUrRhtvDGPaHocg/FsLqgw/uFIEIgTm4r9uFDlTNi4wibPLYOyjNleT2MWhHX5vq6KZGkcKDekPTRWX1fghIkPiqIvYu2jESiR7LBLSEmKVhzZ92FOkcG6mCsX8lhjbbLjEDxKth7ysPns7QJxfPB3AUIIoa8rG8tB98rTxohNOwIK9vY+V3ZWvqmUiyO5sZ6fKRD7Y11zEpsLKhEslaxMWFQDAq8IIbRqRQxdb22m2LLvIFS5OmlRYbgioIDLOmp8gunMjZgbN++UkBSdA4K2TO0p+FkIRAkhMRtu3ID4AGWo1MhlRXo24BwYVsN3+DdCT9NuJwN7n0srZkV5NuhyGeHI0yUswzWY2MxU4oqUr/ujsoSkaIUqXL5tKim/Irw73tiMUxrtHrCgK0OlxpUJi2o0ujKSzXvYOmnZ15WN5Z4EKpnihCCZYW1oC2NrXtH9riFVJEElr4m9AO1UhkqN4YqAgjciFRVszTnwtICUgGbNvBkzVp2uobXHa1uKNGvmPbP24H1dZLBeEgJREj1L49xl4T8bq68rwhUBBQnxMUm2zqtRPH1eS5HBeqmppTvC1knLIPCu5tx/I42ubEwjhtBI0CP+f1n5JoqP6Zx8WsS43oWzCfXyCPvnHyftwT2RoldJGLhw7jLlLVsilxEOiOVh+/N3bIrLSF7j0iKEjKN5y/AsKTZjlYhgqSQhPqYXit4ysj+3a3Rl6WxmxnXcujt7ps2vkffXnHzV2paFH7WCsK5cRhijE0tihNIe0bM0Ts+Bc2BY3eMYLNSsmYeydn9XctTEP6KEG5qmlu6IplaHFKGRwDtbJy0bzxc+0PH/Ewr79xVBJSlaARpMbO/C2YYqkqDys1d9gm8GZoIWjIiJ25IMXVWgXEY4QqSSM2x/vr64rhXIyotsmXNgWN3U0h3BtldpddKiOk/lV0iKViTEx/Sypa8HZVB2Fp6+A8d9M2Wu2Tpp2T308J69z6UFkV0Q1uW7nRTJ0gQXQFyU7+Vg/4YvDv24l6tgXr4vsL68f17Gstf5vKjAv0OC/CxmQ6bc1+/rRf1oLN44F1TCcS0l0bMkggnwCLwTF8t6lPfvTvql8dheSKph82gsIT6mN1wRUIDPA/ya1PVL9UCs2Gpvx627s3FpjplEmI5W/fxpcXGyDNoMCt0zmixl6KoCX/Q1kb8di8h4w6OEL4JFh//2zumf7Dl8Vc6VywhHsCx9FuwE+RaAPhUUlV+6yfdnhPgwKMjMN8KkiiQo0G3C6zuKHiURo4HL+KiOW3dnv8j2ciWKCrpKnjK1QA8pJMjPwqbNgWQKja6M5KM3d2vq4g4uP9905kYMnNAcKD23nyui1H4+R7I1dXEHFzU8JxWz9KLU4qmkHY/3b7ncAY+WUVZksF46/ZM9BgY+nw2cO52d9d0B/n7EZeR5QPXtkCA/i7sPzrSfz0nlQ/ySKpKg9unfrwoJ8rM4B4bV5YY0I5RTEftTxFj25HhtC1JFEhTX3gCm3dXmnuhiU4ASoRG1bmasEtP2OweG1anrl+qPmq5WsnVfdzgEOl7bUkRSdB5OmHw9B1cnLarrsd/T1Fraw7ha3zS6MtL0w6+9lovdSq6IkkZXRuZlLJNzccQ3IbLkdA2t5Xq38cxEwVIsIeUSFiOuiJOnzztWfaXRdOZGlFCMm1xGODZuP876535d2VgulxEZPjHYJCUI7R98bB7Z92HOiW828+K5ViYsqgFBwxfFiYgQ4ckGf13ZyGrc4siun/Bou4CsuOsgshbUjS2mr+dloOdUtZknCQghlLr2jTZ9btICNjc8zHIvfNiEqsLl20iKLui4dbeLK1mckRhYbmJ96X7XkEZXRu7Tv1+1T//+4d36U6w7Nfwn2ljIqvIG8MwtyOQ6WvVzd54uwcL0BHHhXbL3ubSmH37V8zWY29vYsSkuYyJ1f9jEaPENfCKoTIMLWR9Hq35m3eBOdJHYcR4hEDTkaqMhYvp5lGCuH6u+ksDmZxPBUknU/DkP4GcIfIYYIlsPGa/RlZU2tTpYrVEXNX/OA3ufSwuxQ6M6BgaG1SFBfpaUDf/6U1MLu5UbbJ207ItDP+7N2/Yfv/Bt47JP/37Vbv0TEVzBhHGAZla4IqCgxzFYCASKzTb4T6ajvfUCmI1VRRJUni5hGZeGHnYbJEUrvjj04zunf7KLRMndF+4z/DhfGGyNrmw227taWw95WBUu38b28zLIiJGkaMvvztN3LBe7vd5vf970dsVms28IrghhEyX43uMYLOyx35Oyvfi8FEL8DuMRPxZzlzUh2C5rghBC+dmrPoF7jSYOCfPW/TwFUfPnaJpa21klD6d/sufkbUO/wP18HbsEMcIvB/s3mA2Z24RWA3Vr6uIO8Na9HOzfYOuks9geO7xmjkyiBMGpXBkHY/V1xcpVc9X2PpfWHaOUI5rNp31hbWgLg4nlrUUXV9dlGy8H+ze8yGhO9nnhC09EyM9e9Ym3A77X/VFZAqJ7IkRMdhy/HOzfMFow9lTgJJ31MLeZwdx/rWSv5AhskHYWnr5zv/9R/ERsl1xGOA4VrHuNCy/LgdJz+xkEzWfA44XtfS6tenmEXShjVRVJUFtS3opjvkNeBHh7G+rlEfa9HyfFcjmgMEl2y7HqK4363KTXhcauuQR4Y5hS9Vz1CeMIQM92mQNbJy0byxXPxoIDbQFJAY2ujPSGiztOFXwS3PyiV0nEZOcfQghxUbxWFUlQBz97b/vnO5+P2Sk6/Ld3uNjsWS52Ky0XK7M0urK00a6zddIypiAvV+8YF6rkQwFr3KNm6yHjEbrIacA3W+Non/79KnxNcms4lTa1ulh1LfH+TBInSsbq65xJBkC5hyKD9dJR09UooROlN15/bTHbxsZsyJQXlV+6ie8GuTbYUOaAbeKniiQob7m+cU+T2ZApX7JA4eJSfkIVSVBH9n2Yc7//UTxe7kaEiLHmG74Jsve5tPY+l5aravBuFednKtD3OAYLb3Q60rmcH2OJ8to6aVlTq0PKdcgJxAC/qJiwr8aBKly+7VDBute4tlVTdnIYMuWQuML0TrJN8nhNltTLI+ygNJyhqwrUprzp4CKYG74XGayXuCqG6m2EKhT/w/ZnRieWDB01XY0CjwwcXUJ2JBv6V3imJWhycFFmBQ8u9ZYBMp+9jUiKVqxMWFTDRW3B9vM5Evy4+uVg/wahZr4xDZ23MnDHMz7xL29ovjHH0YpVb8vYbhNOkvCfoWg4F20BiQ2YF86BYfWxby9q+BBc7I370/2uIVsnLQNi6u2x9CKADpvZkCnno2eJ7ncNqZdH2BllajgFL4/h2s/nSHYWnr6z9+OkWPg/Lpm3O0bp0+lAlPqpiscIIRQaNDtPFUkkc7E7ik4sGTpe21KRvCb2gmbNPAszE2wilbVhEdSmvOkIlqXP0qyZ98RwHig9t99ysVvJtpePCJZKfvvnvb97c4HDgzghENHWyV5cBp46ix0vGnHvlpDHNV8qtY/2HN465uTiHtAmWKydA8NquYxwH2VwQ1yi5s95wMwcdUsFVLIdmMvnDQHMW4RQNl/mKDxHuSHtIUnRCm3uCYpP9S7pftfQkgUKF84PvAFekiV9cV1rni4h1luD52jVz59OF48SQLNmHuJS4uGvlZfT663NyWZDppxJBibSb/ji009VPHYOlKqfnjmzK0aH4524WNqbQer4d5KiFTs2xWVEJ5awRpZgQQtXBBSAFtl0iFFyJ1zw+hnxuLCwV7M481gOPnqYwFWyA0IIOQeGUc3Zaytuddv/NBZRmkpmnCqSoA4VrHuNubHaWXj6Tq2lfWg6VR4Yz7y1ddKyosN/e4ekaAvYCV/HGOL3d8cEkWzLOEwWSxYoXGZDphwVb3ymAgHX74t3ZCl17RttebqEZd4YMCRFK/Z8VXeNK0VRX+8OcJ0qLmDrpGXRiSVD2twT1M7C0w+OVV9x5WUse30iizWuebKz8PSdrHzT7OjEkkouJ6YqkqB2bIrL8IUBMp+9zemkxoM0hQ5bJy3LyjeV8v05lyyM6CYpehmUG0JopDzPUdNVVu9jbWgLsza0lXL9zrGFfExyPhmvAELEcwWcj9e2FFkuditnileJ+U5udDrSEUJ7+LR+YP1TsDJhEYFQczIfjkjfiFRUMJXXZ5xnaWvq4o7U9Uv/wmS2XC1c2twTXXxyL7LdvuO1LTUINSd7I1DR1tktQ6gbaXRlZFa+CSH0rKjoCxZDSqMrK7V10jJch4jrCekLcU2IB+G6XUyDJ2RwFS8zVW8AI+g1Av7xwYcrZ5UbKh7nZSxjPZvW1knLuA625ZqsQKIIKt74TKxSvbU5mW0dJ6F5l45VX2nMy1j2Ot8yV912Mu+XxmsEESz1aRF59fIIe172ql+86VHiHVnamrq4Y0vKW3FsG3rm4gFu7D1f1e0Hz8h0nIAwwLnKZBnLoI/X6Pmi8vQbkYqK6Wp4p5s8AF8XT/y5QqSSM3IZ4cjQVQWe/K7+8Ux8H+OFKpKg/j5igy2QgQyxSgihGSvVQve7hqwNbWHuDEFeeYbBI35k34c52twTa31hs2HsbPlouXm0NZ5r28eLiQdEiYtK00yRQIRGxMDgzHy6IyE+pldc4J4aJFUkQeVt+49fmERahIipLignv6t/DAkWbFasn272CFfrRmikwOpM9SrhNtPWScuOVv38KR83YJo18xBCCB05kJqtiiQoX8gJgEwAFAPHjwq9sUn0+eDEiRKbixcuCQA1upwDw+qsfFNpraU9bLoLTkLZltVJi+p8Nbj5hq6GXf5M8siHUgMihA+5jHD0UxWPIWYpL2PZ6+JbeX6jsiXlrTjnwLAavo5VX2kUWh0yLtHU0h0BMgJ8G9+5uTVUSJCfBaRPvLmmbE1d3IEfTwLh9qYnXeKriQMvIHX9Uj1XncsccFn5plK+6kawDW3Kmw5j9XWFKly+bWXCopqZbowgRXdLyltxUKzTU/FbESJEsI8lCxSulQmLauQywqEMlRqVoVLj/f5H8daGtjCRKD0FM6mBuYb5ikSRFK0oLk6WIYRQ8prYCwnxMb1dDbs4D+MB7bjVSYvq8Pb7wmb7ZJASwVLJuj8qS3CixFZQG+5RwhfEo1U/f5oQH9MbnVgyNFO8LOA63bxhYd7W1MUd7edzZqxRgnRTPINC9CiJEOGdjcobkYqK5DWxF2DekRSt2K0/lcZV/Avd7xrCv/BNOnPT7un6sb48fR7bm31PpMBXGzv8eUKC/Cyp65fqdxaevsPlmgIb3CMHUrPDFQEFjAy9UW03V0k0Pgnwdh+97eGq4+Fl2XrIwy8H+zdoc0+Umg2ZclsPeTgvY9m26MSSofbzOZLpfhSHv98tKW/FWRvKSFsnPSMNdkJ8TK+x+Nlgf5EsiRDBPVHaoI7uzfxo+az7/Y/iEfJHIUF+lh7HYCFX91RFElTU/AjOFfoPFax7jYs1pKnVIdXoykhj8ca5zIxdd61Mn/UnbjO3fLTc3HGLuzUFvJF4xYixTgPg+bjQGPQ6WcJjlIzV1xWaNfNYzXxjai8wy2XY+1zamrPXKuojZw5xgHdi73NlQ/mCmeT6Vi+PsOOZlr7epYkQMVOI0pIFCheUrALtNXufS7tbfyqNbdFZuN+RA6nZ3ijzs/djWlFksLbpc5MWsEmaINj7eG1LEUnReeazt3m3+SYp2qIMlRu/rmwkuJKnSYiP6d28YWHejk1jnzzhv3cODKu5eB6vkiU8RoltLQkgRyCI6BwYVsOEhIF85dL/vqJZMw9t3rDQsmNTXIa3KsD7GthuwLJP/34VZqimbbshu4aZQCASJBFcAYK7RTwlLlB+Bw+POF7bssLWScu40HSKmj/ngZfV6xe41xFWs/naz+dIbi0/fQehhXkgsQBhJUXll3y+nsD73bxhYd7go4cJts6rUWyPHdypMpH+HPFgsg+vLZZxquCTW1Leiqs/12XxsIizxnzBxZuVbyp1T0gJQiOuWZDVh0rsUAF+usfy4K5LVbh82z79+1XTud1MosQca+LxmwiuMNOlAyCmZ4M6unef/v2qcEVAAXOTwpX225IFCteWj5abvaHsDKEeXJWfiU4sGbJc7FbyMQkFf79yGeHYkvJWnCqSoNhYT3CSDfeA2FtfwyuL5bo/KksOfvHBjwiNZGmxpafEFJwkKVrR4xgsPPbtRQ1+9AbVnZkdbe9zaffp368CnY+ZQJgQGqkfZizeOFdfXNfafj5HMl1IE/ThBnV0b/v5HAkQJeZ4E71LItiE0zW0lqRoxQcfrpzRnqX28zmSJQsUrvdXR5Xu/TgpVhUu3wabU7DVIBXAxdyPmj/nwcvB/g1c1s8DwMY7JMjPAptuLtqk0ZWRth7y8DNSOCT1kA/9DWuuc2BYfeRAarZGV0ZOdS0BhfeXg/0b+GavOV8kt6Yu7vh85+o9eLFJLggA6Cjt1p9KYwbeMd2jEDCmDJUaVeHybVwNdj4TJ7mMcOTpEpYhNCIKh+8KhdquJQsUrq2pizsgRgIXIxWz30RwRdCj5s95gNBIlfYMXVUgQgjZ/7f3bzPtXWh0ZaTZkCn/fOfqPfhCh0t1cCEVAN6IQwXrXgsJ8rN4I14JvEtgX6Lmz3nAtu18Ugbl24saIEpwKsInO11/rssCpHGqsVupa99oIyla4a0+5A1ZYipzcyEPYKy+/mQRBB2l8XQYk7jt079fpYokqJlg1JhaFcbijXP/vOntiiULFC44nhMSaVJFEpR6eYT9yIHU7NT1S/W4QjB+1i96lLgfUzMdK1a9LUMIoYOfvbd9JhBFmH9/3vR2hbF441ymbSUpWpGhqwokKVqxs/D0HS5LZTDlYrie76Blh9BIZhxX3qWOW3dnQ1tgo8+XOSyXEQ44LSIpWjFZiZr28zkS9fII+9a0d//C11MAzsgSxChBgBZXwbWaNfMQxChNlNnizwMeppmgdu1Ju2PHprgMY/HGuWZDplxfXNeKT3y+eJzwZ1BFEhSckx85kJqdn73qk5AgPwtuTESC5LsxNVNABEslHbfuzsYX0OlOjmD+LVmgcAFJ2rEpLkMuIxzBsvRZzPCIckPaQ7mMcHTcujubCzuCa6jhm2dvAIgCV0d/4F3S6MpI/D5se+cydFWBU5nDePzSzsLTdyZKlDS6MnLLR8vNylCp0dt96FOyFKcKPnlk34c5OKFhWx4gQ1cVCJL5IG7GRvomHMnNxPIg0Ed5uoRlRw6kZv9509sVYBSZuyau34+nz1+yQOGCXazZkCmHnawyVGrE3bZCWbingycT9yCA4ZuphBE8KCRFK4rKL90U+rtgzkGYf1tTF3fA/MNJkrH6uqKfqnjMrMVp73Np9cV1rVxWTwASAeTF2/0OZUC4mNPt53MkZkOm/OvKxnKEEJLLZYFs26FyQ9pD5lyeLPKzV30ykfcQnVgyhMcYT4Yv4Ne/HOzfwKbTgwiWSnrs96R+syQI7fry+29O/2TPYeOD8aM3rowzMOz7/Y/iJ5IG/2+Rs4lyQ9rDsT6/xzFYyIa6LK77AemzfF/IjdXXFczdMTx3Ufmlm9aGtjDm37DtWmdOtIT4mN4A/0Br8prYC0w3dLAsfRZkIAkN+uK61t+d9EsIIfRSCPH7pAguZjh9UY8MN6zHa1uK+hyOfxntOfkSmDqlDQVjoSJJ6mGoQvE/mzcszAO7BPGZ+uK6VifprH/s5//eVPrYW20ZDTCu8Lbh8+9Y+X/OHo9HTV9c1/qi++LjYzzX6HOTFhSVX7oJz+fJdnlrDuBhJjCvw5WvuMZqw1j9gF8bqlD8D9hAaDe80ymv22nv/oWNDWeGriqw3JD28OvKxvI+h+Nf9LlJC+B9jDb+Yf7AfSe7Tnrqh7Hm7lhzI8A/0Dr46GFCXsay11klS3Gq4JOQ9YYXumMzVins1awHvb8dmQ1FcSeiFzQesoQvvhCwOFmPlRDJEr4Ahr2a9QChp+nQ+O+dA8Pq+nNdFjBOX1c2lnd1dVP23t9fmej9lGEv3Zs7N0KGEEI7NsVlGKuvK1aumqserViiJwMtaij5frzg3oSZ0hfTedyN1jY+bFBgnDkHhtVCsq1szzfR+ngPrIhSqiIJKkQqOXPim82pJ77Z/EIXGRvsHTw/bETfM9H725HZubkrqeLiZJlcRsi5EBzj/e6Z0V/w7kF0z/37Zzw8OzbFZbB1fzcJMoJhDpalz/rgw5WzVqx6W6ZNedPRT1U81qZU8KJm0lTBhpAhVLv39gLmaYGCn2eCQGM/VfEYNhS4fYL3IOR3AMdp+Lia7CLNtB9sAN47Qug7vsx/LtqJ9wdzzrF1n36q4jEXBGy8z/fBhytnQZFeX9x/vGDFs7Tuj8qSg5+9tz1Ylj6r97cjs7lQ5mYevU2GKI3Hs+QJk/UwCdWzNJFFElKlERpJnfZ0/VjX4L/HrxG9RcIbE+Kud/p7lkT4vl/EOeZ9TMmzpIokqJUJi2qS18T+8vlO7joQiJIyVGqMTiypRGgkKMxbA7PHMVgVNX/OnUMF66Z98d3x9sdYBMkT+Zno70VjILwxIfbZ9JznIsR+EcnSFGA2ZMqPHHga9Mdmuh8zDqLHMRiv0ZWVevtIzD0wt9n7XA1cVlgWIUKECBEiRPATkyYdf970dgVJ0QpQZ+WC8TJjlHxV/DVYlj5LGSo1Jq/6t7kzRbhShAgRIkSIEDFJstR+Pkfy501vVySvib1gPnsbcVFGApcH8DVRQmgk6NtYfV2hWTMPHTmQmi0SJhEiRIgQIUIkSy8EaD3gRXHZfCjwKClDpUbQO/J1NhpeOFEkTCJEiBAhQoRIlkZFUfmlm/f7H8WzUZyU+fe4gmiPY7DQnbYv9fVLwo8Z5TLCAUUDZ0JpFBEiRIgQIUIkSxPEUdPVqB/rmpOg+vFUAruZXilcwNLXR2+jkTtmmvtM0l8SIUKECBEiRLI0AcJ0oPTcfufAsJqprzJe0gHfce8SxCiBR4lvRERMjxYhQoQIESJEsjRuWC52K00//KoHD5P57O0Jkw78Z5KiFROt9SZChAgRIkSIEME1pqSzdNR0NYokqU9JirbIZYQDMsZeVA/Ok/ooXKvRlUEwt9gzUwRJ0Yrc3Bpqxaq3nyly64tCk95qL4zBC+cuU7jQZYauKnDFqrdlmjXzRiXsQm8zs1+ZbRZye43V15/zWk+mMjkf+gv6YjzjVIh95qmvxgsh2SZP7dSmvOkQqur5RMamUG3JRJTPoSAw/jeslDtRL4+w7/04KRYe4kVEiUmkMKJEsl29non28zlT9lbBS0RopAzKi555upY74aPhmqihFWJfiONHuIRWfBMiptu4ni6bzvG2l5VCupaL3UqE6q7Z+1yfMNW8Rwvghgc4XttSpNGVJbuP3jhrrCqSoMw95GFVuHzbZBZXoRlnKA/zdWVjOf77HZviMqabAYcdnXNgWF1z9tqKXxqvEcxr3omLpTdvWJiHj0WhtdNTgWOEEDpe21K0Y1Ncxsbtx00nvtmcunH7cROzzcyiqEIYw3j7RhvDfB/LuK3D//94bUtRV1c3Ze/9/ZUX9ZnQCBfT3kwEQrFN8IzMtiavib0QEuRnEZJ9YY7L0WyoMuyle3PnRsiYY1NoayLwE1gfd335/TcwBxFCaOP246Z34mJpGIv4PPZn64FGCNO5/fnZqxBJ0ZbROsQdFP5kQGFESYxRYglQbVmjKyPrrc0IvF+qSILaWXj6Twih2AxdVWBxcbJMyC5V/Nn3fFV3rePW3dmjefqcrmaq3tqcbDZkyu19Li0+BoVioJkLaJHBeqmppTvC1knLohNL0htt/Sg6seSDRls/QgihRttlVG9tTk6Ij+m197n0ylCpUSj9DlmnYCPwftXoypKdA8PZCCEjX9vhKfHFOTCsNv3wq97a0BaGt8dTny1ZGNGNEFogBA8VkPCdhafv1FubZ+P2hnkt3m5VJEHh1+qL6/5FLiMWCGHTsnH7cVO9tXkt/vy3uu1/2vtxkkUINhXGpXNgWB0S5GfpcQwWVtf+449NLd0RzH4a6bh+pIp0UPXW5uSVCYtq7H2uJ8RQKOQpJMjP4hwYVn9d2bgiK9+UHJ1YUnn6J/uTOTgy//pRo+0yik4sSd/zVZ39UMG610iKVhirrytYJSiWi93KXZ+fXM2UFcCzyJShUiPsrOAYyxtEydZJy/6v/oePERqJd2BbdZxPE7mfqngcEuRnCZFKzuCD3tZJy377572/y2WEo9yQ9lDI3iX82TW6MtJysVv5oiNRWyctA82urHxTaY9jsFDI7dfmnugynbkRM5YOWVOrQ1ps+EdkVr6pFKGRosV8bzcz6xTvV9A1A0PN93kMthAhhI5W/fzpUdPVKE/jFNdrs3XSMtOZGzEaXRlp73Np5TLCEfZq1gO+t5W5WbF10jLm12jEydZJy3530i/xuY14Fren5wfbKhT7aT57G4GnZbf+VFp5dXO0p37C22g2ZMr/Wnk5HZK7uBCl5qrvnAPD6gOl5/b/tfJy+nj0G0ccQCPvauWquWrWSUqjrf8DT7IC8N3e59Ier20pqrc2J3Mdo8TEye/qH0PjZ3IcgdCJIi434Um4FBYe5s6WCJZKohNLhmydtGy3/lSa28MkiCMOyDa197m0eJtho/GiNhPBUklTq0Oq0ZWRth7yMBuCst4cp548FPiGjM+EDzaHe76qu2Y6cyOGeZ0qkqBUkQS1ZIHCxSRNTa0OaVa+qZSkaEU/VfFYCON0siK97edzJB237s52DgyrpxIkznWfgsdz6ZLot4VuW6ECx4ukemDuQb9GJ5YMIYRQXsay1w+UntsPNpSvbYdEJ4QQqjl7bQUQILytMAc92Zq58Qcf7Sw8fed+/6N4f4QQOvjZe9ujE0ty6H7XEBteHuaRHBAlOA/9a+XldPe9vPri+qmKx/AceGyVp1iQ0WINhHJsM16vjFDhHBhWa3Rlpfgkh4D6hPjFvXkZy15vxzxPTGJuNmTKlyyMaM3TJViEQm5hZ2Q2ZMrBaAFydf/aGeAfaN2xKS4DIYR2Fp6+Y7nYrQQjB4Tp2LcXNVs+Wo5U4fJtfDbs5Ya0h5BIgfed0I7roRpBx627s5m/25q6uGNLyltx+LzU6MpI6N+uhl3+XQ0I9ejfP0xSdAFf5zDEwZkNmfKi8ks3mb8/aroaxVyAE+Jjep+5KPXSzbyMZXKzIRMJYVxu3H78MkIoSoi2FY/hyco3lXoiSnGq4JMnvtmc2o5G4tBuddv/VGtpD4ProhNLhjpu3aXu9z+KDwkK4LUNPfld/ePi4mRUb21OZnKc1LVvtKVs+NefwhUBBQgh5KkWreVit3J+RBvhD7vVo1U/t3na+UyFMHXcMpUaizfOtfe5tM6BYQREiQ9GDwJew17NegBn7vCdGZTu6W9tPeTh3fpTiC2CySYydFWB7nP1aecVC5alz3L3iTE6saQSITSEL6QJ8TG9W1LeituS8kysSPauz0+ubrT1f4DvGJpaul1uD4VRCATX3udCHbfuzp4bf/AR/jv18gh76vqlevBiIITQ3o+TYl8KsV4qr26OBiLZ1bDLv2NBGflysH+D0McBtJWvGxf8ucIVAQW2TjqLeU1exrLX8zKe/ZvjtS01SxbWtSKE2tDaula5XBb4crC/XigLcl7Gstfh3/Y+l/Z+/6P4o6arWWAnR8g7gYAkjmZf+U42snZ/J9i5A54WZaj0ORuKkficI/s+VMhlhGPHprgMe59L23Hr7jPEymzIlCOESGPxxgK+9tvTZzoy6jXhioAC58Cw+n7/o/iXg/0bzIbMbUXll26SJPVQLpcFkiT18Kq1LcsfoZHz/61p7yKE0KdsEiZbJy3T5p7o2qd/v0oVLt/m7hifwdZDHu5xDKJwRUCBJyMLnqfxfFaPY5C3kwH0IYQ8oT0tPE+DnCtAauI5dyq+U8dx8IsPfszKNz0JyCSCpRJbJy2rOXttBUnRltzcmmd0Rfg44cG44R5ZVSRB5Wev+iQkyM8CZB+OCramvfsXhNCnCCEkl8sCyZS6Vrlc1osHZgoNsNgKJQsO8xhRuIcMZEwg+yY0aHYeQgjh2UZCTs8OlqXPCgnysyhD5cYR/TwkQwihroZd/ksWlJHMa4WQpYn3p1A3orgtPVZ9pbHY8I8nm/328zkSja6MTF2/VA+nL9A/7szqFQg1Jz+xPboy0p2I8EwCCp/m5ljPYjpzI6appbvLbMiU23rI+Pv9j+JtPWR8uCLgOTLvjx9LbU17F/3upPfDuR5bhGm3/lRadGJJlq+9MKpw+badhafvdNy6m+Y2VGeY12hzT6xNiI/p7bHfkx4qWPfazsLTdzx9FgQz8lVAczp5lvCAX4i10eaeeO66qPlzHniaGPY+16if3dXVTSG08Ek8G5+N3LHqK415GcskcAQHxAE0vHp/OzJbLqtwYEdYRoTQc/pe4M0Q4iIM9kNIxx0kRSv2fFX3oKm1/UmcWXRiyRDd7xpqtPVLGm2XkSqSSK45998oRCo5805cLE1SdJ4n4V6hLMj4BlWTXoln/g0hhCi8D4VElKYLnAPDapKkntkc4n2Db6jArriP+DOY/TyV+rDehNsThpghDE2tDml0YsmQJr3ySczSyoRFxKoVMTRJ0QUwTv3xFxMS5GfJz16FfvvnydU/X7n3PlvEBjSUfH1cNTf+4KNaSztudD/w/Lz/iGReP4rhFmedlxcdfMeDk+/28zmSramXbnqatLm5NaeKi5M9JhM89vN/DyG0B7yKfF6Qeuz3pMwjOKbRAm8FcwOAbwxAU0TIniWhIT971ScIof21lvYwGLe4PbR10jL3/38A8gG7vvy+4vOdq/cIldg6B4bV7hOFrMns+kVwh5AgP8vvTnp/V8Muf5w8hEglZ3CtKGYfgSwNPiaZ1/CpT/FncYfOpJkNmZK58QcfwfxjzsOR75fT663NVEJ8TJK9z6UPCfKz+HtomJGkaEuRwbpYn5u0gMnCprIb5MuuVCjPK2L0CaDRlT3TT+5x2uFpohqrryvwFG5A+/kcSeraulahvge8/WDYzGdvo73/77ynTcAHGLlMRehZNXoR3BlqiLEjKdoSrnylEddZwgPw8USFplaX1NZJ5zz2q3tv78dJscGy9FkjO3z+kwusBI8RoZGjYoh1wcmuSJR8S2QnMHafAPcC4senfD8ydj/XNpKiC4oWRrQ2tXS7mJIkzHW/qdUhbWr9R6S1oa30yIHUbH+8oThG4h3qWk1nbogjawZ6cXi+6Hg8hhttLLuJxHNxOnPjDz6Sy2WdQumbl0KI3xFCYZ68LNBubcqbz8XHiJsA3wMSE0iKjktdv/SJSrLTRazFd7TMfhrJxGkp6qcqMnJzV1KiLRHBlmcJIbQf91TT/a6hV/8Q8e94/+GZ48zPAKIkFEFfbC1YhtBTFf0bnY50sKO4JAvMQ1snLdv1+cnV/viulOF2M7pjPVgN+hbBPcbyGEAA8IuICd8HfdT8OQ+aWtufSXm1NrSF5WUse/L8IGk/2k6KCJZKAvwDrXzPiIN2j+bpdQ4MqyFuyT1/5QghVFR+6SZTLRqH6FXyHhgLixHGG17SZfDRw4SjpqtRzF0ulJ7ge1ydkGzJTAX0iXNgWP3bP+/9nQiWPvFCQ7YsTpQYdsWBx/B23Lo722zIlPM1uNvDhlmBP+uICvlCC0LoyVE32EymnILTNbTW39PuHRrsflGW3530NTaDvkX4Fi9aJIXgTiUpWhGufMXF9JQAKcBqABmhPceqr+iZ+kSqSILasSkuYzPPgxPxvsBLREBGn+mHX/V4+Rboxx7HYJ21oS2t/XzOk4BioXuXhPT8+KbFnVgyO2r+nAcdt+7OXpmwqGbzhoV4EHeGvc+ltTa0lTa1uqZtMKTo3fQ9IFNx6ZJofaPt6pMjKLdgL8LrqOEabzsLTz+X/KXRlZHOgeFsPmfYgtTPnq/qNKB3ptGVoaLDf6v4fOdqi/ns7SdVPZwDw/oA/8AVts4RiSMcEk+LJUxgY/V1hVxGOPZ+nBQbpwo+CemuIoQLp2torVB3gzihT12/VK+KJCjmmNToykhlqNToHBhWu6UiCo9VX2m0NrSF4USp/XyOJGr+nAfMcjx87jswXEyV5KOmq1HHqq80gvcM2gTiatDuroZd/urlEXY+K+6OhckqRPuir8oNaQ/tfS5tUfmlm1COx3KxW9nU6pDWW5uTexyDhbia+v3+R/GeCIUy7KV7oOItpL7Cx5dIkviDY+X/ORu3oczfa3RlZM3Zayt6HIOFzoFhtXNgWL3r85OrPTlMViYsqlGGSo18t6GqcPk2mIPwdaPTkX6s+kqjZs08hNCIIGVIkJ+lz+H4F082x/9FiyVeQ+3gFx/86HQNkbZOWhxtAoa76OrQaEUu1csj7AihWAEYYcuShRHdNobHBNqXlW+imB4nfPBrdGXkoYJ18kMFwlhw3EYLrUxYVGPrvJyOe4uAMFkb2kqjE0sqtbknKI2uDDHVzaMTS4YOFayT7P2Y/6VOpotnIiTIz7I6aVG8taHtiSoweAQ16ZVZqkgiLWr+nAcIPV9bDXDws/e2f77zKcEVUv0xfM4xA7ynI4TQP9qUNx0ZuqrAkCA/S0J8TK+t81mF9REyMZINhhBKG82GLlmgcCWvib2Q7A534GPb8fAibe4J6vnahVejrA1tXQiNhHZ03LqbxmwrESyVrExYVCOZyKQ3Fm+cG6cKPilSjulBmqC4LPyb7ncNHSpY9xqfDRGcpSM0koTQfj5H8tQIP8VIJsNI25ifs2SBwrUyYVGNUDwsYIDu9z+K37xhYR5405gp6E/TXkf6EydKRLBUsu6PyhJ7n0srBC/aRD0XfOwzMNThioCChPiYXk/jFLxNzELQcF2cKvikh3hS3oNZrNxTmvZ0HHdC6R8oqL0l5a049fIIuyqSoDyNTWZhXbrfNdR+PkeyZIHCZTZkykOC/Cy41ABfbadcRjjMhkw5nEYwC1fbOmlZraU9zNMcVC+PsCevib3gP96dATZQcuQyIjU6sWSo/XyOxJPui4gReFKr9dZEQOjZIzc8RflFO3WNroxECM3l8wKE1fWzuMUaOzylYzPbjQmO1WzesDDPfPa2YJSgR4xSwDP1DJcsULiA5OJ9yfwZDNvnZv7qoUwEZkOm3E36BFPXb0vKW3EB/oHPFBDHPaKe+uyNSEXFwc/e235k34eCUvIGCQs43pjOXiO8D52uobVCEw9125NYqEvoyZ4wN5ob1KfvHCpYJxditqPZkCl31818bt7BZgafg0sWRnRvTXv3LyFBfha/WZLxTXamSufx2pYi5tmeCA+LnVwWuCXlrThvDyp8IO8sPH3HnXaObty8c/XVP7zy77/9897f4dpX//DKvyP0bHaDkCYBFCs9d6GNuNVt/xO0Bb8mRCo5c+KbzalCLiHBMHBPslWgj/E2R82f8+C3f977+ztxsXTymtgLeOFoIbQfgqPtfS6t6Ydf9b82tV+G3y1dEv021CAT2uIExcTBdja1dEcw+wzGqZC9f/jz7/ry+2/svb+/snRJ9Ns99nvScOUrLmYtQ6EAD9rfuP24aemS6LdhbAqx35hF4yErs8d+T8q0J4cK1r1m6yEPhysCCqbD2Nz15fffPPbzf4/ZTkjAwO0mQgiNSZbGIlEiJuYh8OXuFie9zFIKQtu54gu/+extpE150zEe97gQ0lzHs2lhtmc04Om/QvQoeRqbQiW8xurrCs2aeQi0a3A1+hf1zXTRKxLqGByLYAi9Pcbq64oL5y5To1U58GRLYSwLfVyOZT/xfp4wWRKFxthZ5LxBIuQywjGa5pLQileKmNnzEMarkMctPj9zc2uo4uJk2Wh9ON37dzq0z9NYnAnzcjp4PWGDPZG2/n8JaC4iML8DVgAAAABJRU5ErkJggg==';
// (переменная _partnerQR объявлена в начале скрипта)
// единое окно партнёра в базу — через Edge Function partner-cabinet
async function callPartnerCabinet(action,payload){
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/partner-cabinet`,{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':SUPABASE_ANON,'Authorization':'Bearer '+SUPABASE_ANON},
      body:JSON.stringify(Object.assign({action,qr_code:_partnerQR},payload||{})),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok)return {error:out.error||('Ошибка '+res.status)};
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
async function openPartnerCabinet(code){
  hideSplash();
  _partnerQR=String(code||'').trim();
  const r=await callPartnerCabinet('init');
  if(r.error||!r.partner){
    document.body.innerHTML=`<div class="pcab-err">Кабинет не найден.<br><small>Проверьте ссылку или QR-код.</small></div>`;
    return;
  }
  // справочники из ответа функции
  const d=r.dirs||{};
  S.delivery=d.delivery_types||[];S.statuses=d.statuses||[];S.orderStatuses=d.order_statuses||[];
  S.courier_cities=d.courier_cities||[];S.cities=d.cities||[];
  renderPartnerCabinet(r.partner);
}

async function loadPartnerDirs(){
  // справочники уже загружены в openPartnerCabinet через init; оставлено для совместимости
  return (S.delivery||[]).length>0;
}

// ═══ КАБИНЕТ ПАРТНЁРА JYLDAM — вид как у кабинета Fullfilment (partner.html), 18.12.2026 ═══
// Данные заказов — действие orders2 функции partner-cabinet (функция базы jp_orders):
// сводка, города, страница. Вызов курьера, заполнение и правка заказов, этикетки,
// заборы и QR — прежние функции ниже по файлу.
const PC2_ST={new:{t:'Оформлен',c:'#8a94a6'},way:{t:'В пути',c:'#2546c9'},wait:{t:'Ждёт получателя',c:'#c98a12'},done:{t:'Доставлен',c:'#1f9d55'},cancel:{t:'Отказ',c:'#d64545'}};
const PC2_PER=50;
function pc2Css(){
  if(document.getElementById('pc2css'))return;
  const st=document.createElement('style');st.id='pc2css';
  st.textContent=`
body.pc2-on{margin:0;background:#f4f6fb;font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#14182a}
.pc2{--blue:#2546c9;--line:#dde3ee;--soft:#6b7489;--ok:#1f9d55;--err:#d64545;--post:#7a4fd6;min-height:100vh}
.pc2 *{box-sizing:border-box}
.pc2-top{position:sticky;top:0;z-index:20;background:#fff;border-bottom:1px solid var(--line)}
.pc2-in{max-width:1320px;margin:0 auto;padding:10px 20px;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.pc2-brand{display:flex;align-items:center;gap:12px;min-width:0}
.pc2-brand img{height:30px;width:auto}
.pc2-who{min-width:0}.pc2-who b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
.pc2-who small{color:var(--soft);font-size:12px}
.pc2-tabs{display:flex;gap:6px;margin-left:auto;overflow-x:auto}
.pc2-tab{border:0;background:transparent;padding:9px 14px;border-radius:999px;font:600 14px Inter,system-ui,sans-serif;color:var(--soft);cursor:pointer;white-space:nowrap}
.pc2-tab.on{background:#eaf0ff;color:var(--blue)}
.pc2-callb{border:0;background:var(--blue);color:#fff;font:700 14px Inter,system-ui,sans-serif;padding:10px 16px;border-radius:12px;cursor:pointer;white-space:nowrap}
.pc2-main{max-width:1320px;margin:0 auto;padding:18px 20px 90px}
.pc2-h1{font-size:20px;font-weight:800;margin:4px 0 14px}
.pc2-card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px}
.pc2-period{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.pc2-chip{border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 13px;font:600 13px Inter,system-ui,sans-serif;color:#333b52;cursor:pointer}
.pc2-chip.on{background:var(--blue);border-color:var(--blue);color:#fff}
.pc2-dates{display:flex;gap:6px;align-items:center}
.pc2-dates input,.pc2-flt input,.pc2-flt select{border:1px solid var(--line);border-radius:10px;padding:8px 10px;font:14px Inter,system-ui,sans-serif;background:#fff;color:#14182a}
.pc2-byx{display:flex;background:#eef1f7;border-radius:999px;padding:3px;margin-left:auto}
.pc2-byx button{border:0;background:transparent;border-radius:999px;padding:6px 11px;font:600 12px Inter,system-ui,sans-serif;color:var(--soft);cursor:pointer;white-space:nowrap}
.pc2-byx button.on{background:#fff;color:var(--blue);box-shadow:0 1px 3px rgba(20,30,60,.12)}
.pc2-hero{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:14px}
.pc2-hc{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px 16px;min-width:0}
.pc2-hc .l{font-size:12px;color:var(--soft);font-weight:600}
.pc2-hc .v{font-size:24px;font-weight:800;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pc2-hc .s{font-size:12px;color:var(--soft);margin-top:4px}
.pc2-hc .bar{height:6px;background:#eef1f7;border-radius:99px;margin-top:10px;overflow:hidden}.pc2-hc .bar i{display:block;height:100%;background:var(--ok)}
.pc2-hc.main{background:linear-gradient(135deg,#2a4fd6,#1a35a8);border:0;color:#fff}
.pc2-hc.main .l,.pc2-hc.main .s{color:rgba(255,255,255,.8)}
.pc2-hc.ok .v{color:var(--ok)}.pc2-hc.err .v{color:var(--err)}.pc2-hc.way .v{color:var(--blue)}.pc2-hc.wait .v{color:#c98a12}
.pc2-sts{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
.pc2-st{display:flex;align-items:center;gap:7px;border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 12px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;color:#333b52}
.pc2-st i{width:8px;height:8px;border-radius:50%;display:inline-block}
.pc2-st b{font-weight:800}
.pc2-st.on{border-color:var(--blue);background:#eaf0ff;color:var(--blue)}
.pc2-grid{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:14px;align-items:start}
.pc2-flt{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}
.pc2-flt input{flex:1;min-width:200px}
.pc2-btn{border:1px solid var(--line);background:#fff;border-radius:10px;padding:8px 12px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;color:#14182a}
.pc2-tw{overflow-x:auto}
.pc2 table{width:100%;border-collapse:collapse;min-width:860px;font-size:13px}
.pc2 th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--soft);font-weight:700;padding:9px 10px;border-bottom:1px solid var(--line);background:#f8f9fc;white-space:nowrap}
.pc2 td{padding:10px;border-bottom:1px solid #eef1f6;vertical-align:top}
.pc2 tr.rw{cursor:pointer}.pc2 tr.rw:hover td{background:#f7f9ff}
.pc2-bd{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;border-radius:999px;padding:3px 9px;white-space:nowrap}
.pc2-mut{color:var(--soft);font-size:12px}
.pc2-kind{font-size:11px;font-weight:700;border-radius:6px;padding:2px 6px}
.pc2-kind.c{background:#eaf0ff;color:var(--blue)}.pc2-kind.m{background:#f1ebff;color:var(--post)}
.pc2-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap;font-size:13px;color:var(--soft)}
.pc2-geo h3{font-size:14px;margin:0 0 10px}
.pc2-gr{padding:8px 0;border-bottom:1px solid #eef1f6;cursor:pointer}
.pc2-gr:last-child{border-bottom:0}
.pc2-gr.on{background:#eaf0ff;border-radius:8px;padding:8px}
.pc2-gr .t{display:flex;justify-content:space-between;font-size:13px;gap:8px}.pc2-gr .t b{font-weight:700}
.pc2-gb{display:flex;height:6px;border-radius:99px;overflow:hidden;background:#eef1f7;margin-top:6px}
.pc2-gb i{display:block;height:100%}
.pc2-empty{padding:28px;text-align:center;color:var(--soft)}
.pc2-home{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;align-items:start}
.pc2-bigcall{width:100%;border:0;background:var(--blue);color:#fff;font:800 18px Inter,system-ui,sans-serif;padding:18px;border-radius:16px;cursor:pointer}
.pc2-row{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid #eef1f6;font-size:14px}.pc2-row:last-child{border-bottom:0}
.pc2-row span{color:var(--soft)}
.pc2-pk{display:flex;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid #eef1f6;font-size:14px}
.pc2-ov{position:fixed;inset:0;background:rgba(15,20,40,.35);z-index:50;display:flex;justify-content:flex-end}
.pc2-dr{width:min(460px,100%);height:100%;background:#fff;overflow-y:auto;padding:18px}
.pc2-dr h2{font-size:18px;margin:0 0 4px}
.pc2 .wa-fab{z-index:30}
@media(max-width:1100px){.pc2-hero{grid-template-columns:repeat(3,minmax(0,1fr))}.pc2-grid,.pc2-home{grid-template-columns:minmax(0,1fr)}}
@media(max-width:760px){
 .pc2-in{padding:8px 12px;gap:8px}.pc2-brand img{height:24px}.pc2-who b{max-width:190px}
 .pc2-tabs{order:3;width:100%;margin-left:0}.pc2-callb{margin-left:auto;padding:8px 12px;font-size:13px}
 .pc2-main{padding:12px 12px 90px}
 .pc2-hero{grid-template-columns:repeat(2,minmax(0,1fr))}.pc2-hc.main{grid-column:1/-1}
 .pc2-byx{margin-left:0;overflow-x:auto;max-width:100%}
 .pc2 table{min-width:0}.pc2 thead{display:none}
 .pc2 tr.rw{display:block;border:1px solid var(--line);border-radius:12px;margin-bottom:10px;padding:8px 10px}
 .pc2 tr.rw td{display:flex;justify-content:space-between;gap:12px;border:0;padding:4px 0;text-align:right}
 .pc2 tr.rw td::before{content:attr(data-l);color:var(--soft);font-size:12px;text-align:left;flex:none}
 .pc2-flt input{min-width:0;width:100%}
}`;
  document.head.appendChild(st);
}
function pc2Today(){return new Date(Date.now()+5*3600e3).toISOString().slice(0,10);}
function pc2Shift(d,n){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
function pc2Preset(k){
  const t=pc2Today(),m=t.slice(0,8)+'01';
  if(k==='today')return [t,t];if(k==='yday'){const y=pc2Shift(t,-1);return [y,y];}
  if(k==='7')return [pc2Shift(t,-6),t];if(k==='month')return [m,t];
  if(k==='prev'){const pe=pc2Shift(m,-1);return [pe.slice(0,8)+'01',pe];}
  return ['',''];
}
function pc2Money(n){return (Math.round(Number(n)||0)).toLocaleString('ru-RU').replace(/,/g,' ')+' ₸';}
function pc2Num(n){return (Number(n)||0).toLocaleString('ru-RU').replace(/,/g,' ');}
function pc2Pct(a,b){return b?Math.round(a*100/b):0;}
function pc2Fd(s){if(!s)return '';const d=String(s).slice(0,10).split('-');return d.length===3?d[2]+'.'+d[1]+'.'+d[0]:s;}
function pc2Ft(s){if(!s)return '';try{return new Date(s).toLocaleString('ru-RU',{timeZone:'Asia/Almaty',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});}catch(e){return pc2Fd(s);}}
function pc2Badge(stg){const s=PC2_ST[stg]||PC2_ST.new;return `<span class="pc2-bd" style="background:${s.c}1a;color:${s.c}"><i style="width:7px;height:7px;border-radius:50%;background:${s.c};display:inline-block"></i>${esc(s.t)}</span>`;}
function pc2State(partner){
  if(!partner.__f)partner.__f={per:'month',from:pc2Preset('month')[0],to:pc2Preset('month')[1],by:'created',st:[],delivery:'',geo:'',q:'',page:0};
  return partner.__f;
}
function pc2Params(f,extra){
  const p={by:f.by,from:f.from,to:f.to,q:f.q,st:f.st.join(','),delivery:f.delivery,geo:f.geo,limit:PC2_PER,offset:f.page*PC2_PER};
  return Object.assign(p,extra||{});
}

function renderPartnerCabinet(partner){
  S.__partner=partner;pc2Css();
  document.body.className='pc2-on';
  if(!partner.__tab)partner.__tab='home';
  const tabs=[['home','Главная'],['orders','Заказы'],['pickups','Заборы'],['profile','Профиль']];
  document.body.innerHTML=`
  <div class="pc2" id="pcabRoot">
    <header class="pc2-top"><div class="pc2-in">
      <div class="pc2-brand"><img src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
        <div class="pc2-who"><b>${esc(partner.name)}</b><small>Кабинет партнёра · Jyldam Logistics</small></div></div>
      <nav class="pc2-tabs">${tabs.map(t=>`<button class="pc2-tab" data-ptab="${t[0]}">${t[1]}</button>`).join('')}</nav>
      <button class="pc2-callb" id="pc2Call">＋ Вызвать курьера</button>
    </div></header>
    <main class="pc2-main" id="pcabView"></main>
    <a class="wa-fab" href="https://wa.me/77072109898" target="_blank" rel="noopener" aria-label="Служба поддержки WhatsApp">
    <svg viewBox="0 0 32 32" width="26" height="26" fill="#fff"><path d="M16 3C9.4 3 4 8.4 4 15c0 2.1.6 4.2 1.6 6L4 29l8.2-1.6c1.7.9 3.6 1.4 5.6 1.4h.2c6.6 0 12-5.4 12-12S22.6 3 16 3zm0 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-4.3.8.8-4.2-.3-.4C5.9 18.6 5.4 16.8 5.4 15 5.4 9.2 10.2 4.4 16 4.4S26.6 9.2 26.6 15 21.8 24.8 16 24.8zm5.9-7.4c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.3-.2-.3 0-.5.1-.7.1-.1.3-.3.4-.5.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5 0-.1-.7-1.7-1-2.3-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.2-.6-.4z"/></svg>
    <span>Служба поддержки</span>
  </a>
  </div>`;
  const mark=()=>document.querySelectorAll('[data-ptab]').forEach(x=>x.classList.toggle('on',x.dataset.ptab===partner.__tab));
  document.querySelectorAll('[data-ptab]').forEach(b=>{b.onclick=()=>{partner.__tab=b.dataset.ptab;mark();renderPartnerTab(partner);window.scrollTo(0,0);};});
  $('pc2Call').onclick=()=>partnerCallCourier(partner);
  mark();renderPartnerTab(partner);
}
function renderPartnerTab(partner){
  const v=$('pcabView');if(!v)return;
  const tab=partner.__tab||'home';
  if(tab==='home')return renderPTabHome(partner);
  if(tab==='orders')return renderPTabOrders(partner);
  if(tab==='pickups')return renderPTabPickups(partner);
  if(tab==='profile')return renderPTabProfile(partner);
}

// ── ГЛАВНАЯ: сегодня и этот месяц, вызов курьера, последние заказы ──
function renderPTabHome(partner){
  const v=$('pcabView');
  const hour=Number(new Date(Date.now()+5*3600e3).toISOString().slice(11,13));
  const greet=hour<6?'Доброй ночи':hour<12?'Доброе утро':hour<18?'Добрый день':'Добрый вечер';
  v.innerHTML=`
    <div class="pc2-h1">${esc(greet)}!</div>
    <div class="pc2-hero" id="pc2HomeHero"><div class="pc2-hc main"><div class="l">Загрузка…</div><div class="v">…</div></div></div>
    <div class="pc2-home">
      <div class="pc2-card"><h3 style="margin:0 0 10px;font-size:15px">Последние заказы</h3><div id="pc2HomeList"><div class="pc2-empty">Загрузка…</div></div>
        <button class="pc2-btn" id="pc2AllOrders" style="margin-top:10px">Все заказы →</button></div>
      <div>
        <button class="pc2-bigcall" id="pcabCall">📦 Вызвать курьера</button>
        <div class="pc2-mut" style="margin:8px 4px 14px">Заявка до 12:00 — забор сегодня, позже — завтра.</div>
        <div class="pc2-card">
          <div class="pc2-row"><span>Адрес</span><b>${esc(partner.address||'—')}</b></div>
          <div class="pc2-row"><span>Телефон</span><b>${partner.phone?esc(phoneDisplay(partner.phone)):'—'}</b></div>
        </div>
      </div>
    </div>`;
  $('pcabCall').onclick=()=>partnerCallCourier(partner);
  $('pc2AllOrders').onclick=()=>{partner.__tab='orders';document.querySelectorAll('[data-ptab]').forEach(x=>x.classList.toggle('on',x.dataset.ptab==='orders'));renderPartnerTab(partner);};
  loadPartnerHomeStats(partner);
}
async function loadPartnerHomeStats(partner){
  const t=pc2Today(),[m0]=pc2Preset('month');
  const [rt,rm]=await Promise.all([
    callPartnerCabinet('orders2',{p:{from:t,to:t,limit:8}}),
    callPartnerCabinet('orders2',{p:{from:m0,to:t,limit:1}}),
  ]);
  const hero=$('pc2HomeHero');if(!hero)return;
  const a=(rt&&rt.summary)||{},b=(rm&&rm.summary)||{};
  hero.innerHTML=`
    <div class="pc2-hc main"><div class="l">Заказов сегодня</div><div class="v">${pc2Num(a.total)}</div><div class="s">курьер ${pc2Num(a.courier)} · почта ${pc2Num(a.post)}</div></div>
    <div class="pc2-hc"><div class="l">Сумма сегодня</div><div class="v">${pc2Money(a.sum)}</div><div class="s">доставка по тарифу</div></div>
    <div class="pc2-hc"><div class="l">Заказов за месяц</div><div class="v">${pc2Num(b.total)}</div><div class="s">на ${pc2Money(b.sum)}</div></div>
    <div class="pc2-hc ok"><div class="l">Доставлено за месяц</div><div class="v">${pc2Num(b.done)}</div><div class="s">${pc2Pct(b.done,b.total)}% от заказов месяца</div><div class="bar"><i style="width:${pc2Pct(b.done,b.total)}%"></i></div></div>
    <div class="pc2-hc err"><div class="l">Отказ за месяц</div><div class="v">${pc2Num(b.cancel)}</div><div class="s">в пути ${pc2Num((b.way||0)+(b.wait||0))}</div></div>`;
  const box=$('pc2HomeList');if(!box)return;
  // последние заказы — свежие за всё время, если сегодня пусто
  let rows=(rt&&rt.rows)||[];
  if(!rows.length){const ra=await callPartnerCabinet('orders2',{p:{limit:8}});rows=(ra&&ra.rows)||[];}
  if(!$('pc2HomeList'))return;
  partner.__rows=rows;
  box.innerHTML=rows.length?pc2TableHtml(rows):'<div class="pc2-empty">Заказов пока нет. Нажмите «Вызвать курьера» — после забора заказы появятся здесь.</div>';
  pc2BindRows(partner,box);
}

// ── ЗАКАЗЫ ──
function renderPTabOrders(partner){
  const v=$('pcabView'),f=pc2State(partner);
  const per=[['today','Сегодня'],['yday','Вчера'],['7','7 дней'],['month','Этот месяц'],['prev','Прошлый месяц'],['all','Всё время']];
  const bys=[['created','по дате заказа'],['pickup','по дате забора'],['delivery','по дате доставки'],['pay','по дате оплаты']];
  v.innerHTML=`
    <div class="pc2-period">
      ${per.map(p=>`<button class="pc2-chip ${f.per===p[0]?'on':''}" data-per="${p[0]}">${p[1]}</button>`).join('')}
      <span class="pc2-dates"><input type="date" id="pc2From" value="${esc(f.from)}"> — <input type="date" id="pc2To" value="${esc(f.to)}"></span>
      <div class="pc2-byx">${bys.map(b=>`<button data-by="${b[0]}" class="${f.by===b[0]?'on':''}">${b[1]}</button>`).join('')}</div>
    </div>
    <div class="pc2-hero" id="pc2Hero"><div class="pc2-hc main"><div class="l">Загрузка…</div><div class="v">…</div></div></div>
    <div class="pc2-sts" id="pc2Sts"></div>
    <div class="pc2-grid">
      <div class="pc2-card">
        <div class="pc2-flt">
          <input id="pcabq" placeholder="Поиск: № заказа, трек, клиент, телефон" value="${esc(f.q)}">
          <select id="pc2Dk"><option value="">Курьер и почта</option><option value="courier" ${f.delivery==='courier'?'selected':''}>Курьерская</option><option value="mail" ${f.delivery==='mail'?'selected':''}>Почтовая</option></select>
          <button class="pc2-btn" id="pc2Xls">⬇ Excel</button>
        </div>
        <div class="pc2-tw" id="pcabList"><div class="pc2-empty">Загрузка…</div></div>
        <div class="pc2-foot" id="pc2Foot"></div>
      </div>
      <div class="pc2-card pc2-geo"><h3>Куда едут заказы</h3><div id="pc2Geo"><div class="pc2-mut">Загрузка…</div></div></div>
    </div>`;
  const go=()=>{f.page=0;loadPartnerOrders(partner);};
  v.querySelectorAll('[data-per]').forEach(b=>b.onclick=()=>{f.per=b.dataset.per;[f.from,f.to]=pc2Preset(f.per);renderPTabOrders(partner);});
  v.querySelectorAll('[data-by]').forEach(b=>b.onclick=()=>{f.by=b.dataset.by;renderPTabOrders(partner);});
  $('pc2From').onchange=e=>{f.from=e.target.value;f.per='';renderPTabOrders(partner);};
  $('pc2To').onchange=e=>{f.to=e.target.value;f.per='';renderPTabOrders(partner);};
  let qt=null;$('pcabq').oninput=e=>{clearTimeout(qt);qt=setTimeout(()=>{f.q=e.target.value.trim();go();},350);};
  $('pc2Dk').onchange=e=>{f.delivery=e.target.value;go();};
  $('pc2Xls').onclick=()=>pc2Excel(partner);
  loadPartnerOrders(partner);
}
let _pc2Seq=0;
async function loadPartnerOrders(partner){
  const f=pc2State(partner),seq=++_pc2Seq;
  const r=await callPartnerCabinet('orders2',{p:pc2Params(f)});
  if(seq!==_pc2Seq||!$('pcabList'))return;
  if(r.error){$('pcabList').innerHTML=`<div class="pc2-empty">Не удалось загрузить: ${esc(r.error)}</div>`;return;}
  const s=r.summary||{},n=r.n||0;
  partner.__rows=r.rows||[];
  $('pc2Hero').innerHTML=`
    <div class="pc2-hc main"><div class="l">${f.per==='all'||(!f.from&&!f.to)?'Заказов за всё время':'Заказов за период'}</div><div class="v">${pc2Num(s.total)}</div><div class="s">курьер ${pc2Num(s.courier)} · почта ${pc2Num(s.post)} · ${pc2Money(s.sum)}</div></div>
    <div class="pc2-hc ok"><div class="l">Доставлено</div><div class="v">${pc2Num(s.done)}</div><div class="s">${pc2Pct(s.done,s.total)}% · ${pc2Money(s.sum_done)}</div><div class="bar"><i style="width:${pc2Pct(s.done,s.total)}%"></i></div></div>
    <div class="pc2-hc way"><div class="l">В пути</div><div class="v">${pc2Num(s.way)}</div><div class="s">оформлено, ещё не забрано: ${pc2Num(s.new)}</div></div>
    <div class="pc2-hc wait"><div class="l">Ждут получателя</div><div class="v">${pc2Num(s.wait)}</div><div class="s">в отделении или у курьера</div></div>
    <div class="pc2-hc err"><div class="l">Отказ</div><div class="v">${pc2Num(s.cancel)}</div><div class="s">${pc2Pct(s.cancel,s.total)}% · доставку оплачиваете вы: ${pc2Num(s.sender_pays)}</div></div>`;
  $('pc2Sts').innerHTML=`<button class="pc2-st ${f.st.length?'':'on'}" data-st="">Все <b>${pc2Num(s.total)}</b></button>`+
    Object.keys(PC2_ST).map(k=>`<button class="pc2-st ${f.st.includes(k)?'on':''}" data-st="${k}"><i style="background:${PC2_ST[k].c}"></i>${PC2_ST[k].t} <b>${pc2Num(s[k])}</b></button>`).join('');
  $('pc2Sts').querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>{const k=b.dataset.st;
    if(!k)f.st=[];else f.st=f.st.includes(k)?f.st.filter(x=>x!==k):f.st.concat(k);f.page=0;loadPartnerOrders(partner);});
  const geos=r.geos||[],gmax=Math.max(1,...geos.map(g=>g.n||0));
  $('pc2Geo').innerHTML=geos.length?geos.map(g=>{const w=Math.round((g.n||0)*100/gmax),d=pc2Pct(g.done,g.n),c=pc2Pct(g.cancel,g.n);
    return `<div class="pc2-gr ${f.geo===g.g?'on':''}" data-geo="${esc(g.g)}"><div class="t"><span>${esc(g.g||'не указан')}</span><b>${pc2Num(g.n)}</b></div>
      <div class="pc2-gb" style="width:${Math.max(w,8)}%"><i style="width:${d}%;background:var(--ok)"></i><i style="width:${100-d-c}%;background:#9fb3ee"></i><i style="width:${c}%;background:var(--err)"></i></div>
      <div class="pc2-mut" style="margin-top:3px">доставлено ${d}% · отказ ${c}% · ${pc2Money(g.sum)}</div></div>`;}).join('')
    +(f.geo?`<button class="pc2-btn" id="pc2GeoX" style="margin-top:10px">✕ Все города</button>`:''):'<div class="pc2-mut">Нет заказов за период</div>';
  $('pc2Geo').querySelectorAll('[data-geo]').forEach(el=>el.onclick=()=>{f.geo=f.geo===el.dataset.geo?'':el.dataset.geo;f.page=0;loadPartnerOrders(partner);});
  if($('pc2GeoX'))$('pc2GeoX').onclick=()=>{f.geo='';f.page=0;loadPartnerOrders(partner);};
  drawPartnerOrders(partner,n);
}
function pc2TableHtml(rows){
  return `<table><thead><tr><th>№ заказа</th><th>Создан</th><th>Получатель</th><th>Куда</th><th>Трек</th><th>Статус</th><th style="text-align:right">Сумма</th></tr></thead><tbody>`+
  rows.map(o=>{
    const where=o.kind==='mail'?`<span class="pc2-kind m">Почта</span> ${esc(o.index||'')}`:`<span class="pc2-kind c">Курьер</span> ${esc(o.city||'')}`;
    return `<tr class="rw" data-ord="${esc(o.id)}">
      <td data-l="№ заказа"><b>${esc(o.code||'')}</b></td>
      <td data-l="Создан">${esc(pc2Ft(o.created_at))}${o.pickup_date?`<div class="pc2-mut">забор ${esc(pc2Fd(o.pickup_date))}</div>`:''}</td>
      <td data-l="Получатель">${esc(o.client||'—')}<div class="pc2-mut">${o.phone?esc(phoneDisplay(o.phone)):''}</div></td>
      <td data-l="Куда">${where}<div class="pc2-mut">${esc(o.address||'')}</div></td>
      <td data-l="Трек">${o.track?esc(o.track):'<span class="pc2-mut">—</span>'}</td>
      <td data-l="Статус">${pc2Badge(o.stg)}${o.head?`<div class="pc2-mut" style="max-width:240px">${esc(o.head)}</div>`:''}</td>
      <td data-l="Сумма" style="text-align:right;white-space:nowrap">${pc2Money(o.sum)}${o.paid_by_sender?'<div class="pc2-mut">платите вы</div>':''}</td>
    </tr>`;}).join('')+'</tbody></table>';
}
function pc2BindRows(partner,box){
  box.querySelectorAll('[data-ord]').forEach(tr=>tr.onclick=()=>pc2OpenOrder(partner,tr.dataset.ord));
}
function drawPartnerOrders(partner,n){
  const box=$('pcabList');if(!box)return;
  const f=pc2State(partner),rows=partner.__rows||[];
  box.innerHTML=rows.length?pc2TableHtml(rows):'<div class="pc2-empty">Заказов нет — смените период или фильтр</div>';
  pc2BindRows(partner,box);
  const ft=$('pc2Foot');if(!ft)return;
  const pages=Math.max(1,Math.ceil((n||0)/PC2_PER));
  ft.innerHTML=n?`<span>Показаны ${f.page*PC2_PER+1}–${f.page*PC2_PER+rows.length} из ${pc2Num(n)}</span>
    <span><button class="pc2-btn" id="pc2Prev" ${f.page?'':'disabled'}>‹ Назад</button> ${f.page+1} / ${pages} <button class="pc2-btn" id="pc2Next" ${f.page+1<pages?'':'disabled'}>Вперёд ›</button></span>`:'';
  if($('pc2Prev'))$('pc2Prev').onclick=()=>{f.page--;loadPartnerOrders(partner);window.scrollTo(0,0);};
  if($('pc2Next'))$('pc2Next').onclick=()=>{f.page++;loadPartnerOrders(partner);window.scrollTo(0,0);};
}
// заказ: можно править — прежняя карточка правки; нельзя — окно с данными
async function pc2OpenOrder(partner,id){
  const row=(partner.__rows||[]).find(x=>x.id===id)||{};
  const r=await callPartnerCabinet('order_get',{order_id:id});
  if(r.error||!r.order){toast('Не удалось открыть заказ: '+(r.error||'нет данных'));return;}
  if(row.editable){partner.__orders=[r.order];return partnerEditOrder(partner,id);}
  const o=r.order;
  const ov=document.createElement('div');ov.className='pc2-ov';
  const ln=(l,v)=>v?`<div class="pc2-row"><span>${l}</span><b style="text-align:right">${v}</b></div>`:'';
  ov.innerHTML=`<div class="pc2-dr">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><h2>Заказ ${esc(o.code||'')}</h2><div class="pc2-mut">создан ${esc(pc2Ft(o.created_at))}</div></div><button class="pc2-btn" data-x>✕</button></div>
    <div style="margin:14px 0">${pc2Badge(row.stg)}${row.head?`<div style="margin-top:8px;font-size:14px">${esc(row.head)}</div>`:''}${row.note?`<div class="pc2-mut">${esc(row.note)}</div>`:''}</div>
    <div class="pc2-card">
      ${ln('Получатель',esc(o.client||''))}${ln('Телефон',o.phone?esc(phoneDisplay(o.phone)):'')}
      ${ln('Доставка',row.kind==='mail'?'Почтовая':'Курьерская')}${ln('Город',esc(row.city||''))}${ln('Индекс',esc(o.index||''))}
      ${ln('Адрес',esc(o.address||''))}${ln('Трек',esc(o.track||''))}${ln('Дата забора',esc(pc2Fd(o.pickup_date)))}
      ${ln('Дата доставки',esc(pc2Fd(o.deliver_date)))}${ln('Дата оплаты',esc(pc2Fd(o.pay_date)))}
      ${ln('Сумма',pc2Money(row.sum)+(o.paid_by_sender?' · платите вы':''))}${ln('Размер',esc(o.size||''))}${ln('Вес',o.weight?esc(String(o.weight))+' кг':'')}
      ${ln('Комментарий',esc(o.comment||''))}
    </div>
    <div class="pc2-mut" style="margin:10px 2px">Курьер уже забрал посылку — изменить заказ нельзя. Если что-то не так — напишите в службу поддержки.</div>
    <button class="pc2-btn" data-lbl style="width:100%;padding:12px">🖨 Этикетка</button>
  </div>`;
  ov.onclick=e=>{if(e.target===ov||e.target.closest('[data-x]'))ov.remove();};
  ov.querySelector('[data-lbl]').onclick=()=>printPartnerOrderLabel(o,partner);
  $('pcabRoot').appendChild(ov);
}
// выгрузка всех заказов по фильтру — страницами по 1000
async function pc2Excel(partner){
  const f=pc2State(partner),btn=$('pc2Xls');if(btn){btn.disabled=true;btn.textContent='Готовим…';}
  try{
    const all=[];
    for(let off=0;off<20000;off+=1000){
      const r=await callPartnerCabinet('orders2',{p:pc2Params(f,{limit:1000,offset:off})});
      if(r.error)throw new Error(r.error);
      const rows=r.rows||[];all.push(...rows);if(rows.length<1000)break;
    }
    const head=['№ заказа','Создан','Дата забора','Получатель','Телефон','Доставка','Город','Индекс','Адрес','Трек','Статус','Что с посылкой','Дата доставки','Дата оплаты','Сумма','Платит'];
    const data=all.map(o=>[o.code,pc2Ft(o.created_at),pc2Fd(o.pickup_date),o.client||'',o.phone?phoneDisplay(o.phone):'',o.kind==='mail'?'Почта':'Курьер',o.city||'',o.index||'',o.address||'',o.track||'',(PC2_ST[o.stg]||PC2_ST.new).t,o.head||'',pc2Fd(o.deliver_date),pc2Fd(o.pay_date),Number(o.sum)||0,o.paid_by_sender?'вы':'получатель']);
    const name=`Заказы_${(partner.name||'').replace(/[^\wа-яё]+/gi,'_')}_${pc2Today()}.xlsx`;
    if(typeof XLSX!=='undefined'){
      const ws=XLSX.utils.aoa_to_sheet([head,...data]);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Заказы');XLSX.writeFile(wb,name);
    }else{
      const csv=[head,...data].map(r=>r.map(c=>'"'+String(c).replace(/"/g,'""')+'"').join(';')).join('\r\n');
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));a.download=name.replace('.xlsx','.csv');a.click();
    }
    toast('Выгружено заказов: '+all.length);
  }catch(e){toast('Не удалось выгрузить: '+(e&&e.message||e));}
  if(btn){btn.disabled=false;btn.textContent='⬇ Excel';}
}

// ── Вкладка ЗАБОРЫ ──
function renderPTabPickups(partner){
  const v=$('pcabView');
  v.innerHTML=`
    <div class="pcab-hist">
      <div class="pcab-hist-h">Мои заборы</div>
      <button class="pcab-call sm" id="pcabCall2">📦 Вызвать курьера</button>
      <div id="pcabPickList" class="pcab-list"><div class="pcab-empty">Загрузка…</div></div>
    </div>`;
  $('pcabCall2').onclick=()=>partnerCallCourier(partner);
  loadPartnerPickups(partner);
}
async function loadPartnerPickups(partner){
  const box=$('pcabPickList');if(!box)return;
  let rows=[];
  try{
    const r=await callPartnerCabinet('pickups');
    rows=(r&&!r.error)?(r.pickups||[]):[];
  }catch(e){console.error(e);}
  if(!rows.length){box.innerHTML='<div class="pcab-empty">Заборов пока нет</div>';return;}
  box.innerHTML=rows.map(p=>{
    const st=p.status_id?(statusObj(p.status_id)||{}).name:'';
    const collected=p.status_id&&isCollectedStatus(p.status_id);
    return `<div class="pcab-ord">
      <div class="pcab-ord-h"><b>${esc(fmtDate(p.pickup_date))}</b><span class="pcab-ord-date">${p.orders||0} зак.</span></div>
      <div class="pcab-ord-sub">${esc(p.address||partner.address||'—')}</div>
      <div class="pcab-ord-meta">${st?`<span class="pcab-tag ${collected?'lock':''}">${collected?'✅ ':''}${esc(st)}</span>`:''}</div>
    </div>`;
  }).join('');
}

// ── Вкладка ПРОФИЛЬ (QR) ──
function renderPTabProfile(partner){
  const v=$('pcabView');
  const link=location.origin+location.pathname+'?p='+encodeURIComponent(partner.qr_code||'');
  v.innerHTML=`
    <div class="pcab-info">
      <div class="pcab-row"><span>📍 Адрес</span><b>${esc(partner.address||'—')}</b></div>
      <div class="pcab-row"><span>📞 Телефон</span><b>${partner.phone?esc(phoneDisplay(partner.phone)):'—'}</b></div>
      ${partner.qr_code?`<div class="pcab-row"><span>Код партнёра</span><b>${esc(partner.qr_code)}</b></div>`:''}
    </div>
    <div class="pcab-qr-card">
      <div class="pcab-qr-h">Мой QR-код</div>
      <div class="pcab-qr-sub">Покажите курьеру или сохраните для входа в кабинет</div>
      <div class="pcab-qr-box"><img id="pcabQrImg" alt="QR партнёра" width="220" height="220"></div>
      <button class="pcab-clear" id="pcabCopyLink">Скопировать ссылку</button>
    </div>`;
  const img=$('pcabQrImg');
  // QR рисуем локально. Раньше картинку заказывали у api.qrserver.com, передавая ссылку
  // с кодом доступа прямо в адресе запроса — то есть пароль партнёра уходил третьей
  // стороне и оставался у неё в логах.
  if(img)renderQrInto(img,link,220);
  const cp=$('pcabCopyLink');
  if(cp)cp.onclick=()=>{navigator.clipboard&&navigator.clipboard.writeText(link).then(()=>toast('Ссылка скопирована')).catch(()=>toast('Не удалось скопировать'));};
}

// считаем заказ «забранным» (нельзя редактировать), если его статус или статус заявки завершающий
function partnerOrderCollected(o){
  if(o.status_id&&isCollectedOrderStatus(o.status_id))return true;
  return false;
}
function isCollectedOrderStatus(id){const s=orderStatusObj(id);if(!s)return false;return /забра|забро|собра|вруч|доставлен|выдан/i.test(s.name||'');}

// вызвать курьера: спросить количество, создать ОДНУ заявку + N заказов, открыть заполнение
async function partnerCallCourier(partner){
  const n=prompt('Сколько заказов нужно забрать?','1');
  if(n===null)return;
  const cnt=Math.max(1,parseInt(n,10)||1);
  const btn=$('pcabCall');if(btn){btn.disabled=true;btn.textContent='Создаём…';}
  try{
    // до 12:00 — заявка на сегодня, после 12:00 — на завтра (курьер уже не успеет сегодня).
    // Партнёр Барахолки вызывает курьера на сегодня в любой час.
    const nowLocal=new Date();
    const bar=!!partner.is_baraholka;
    const afterNoon=!bar&&nowLocal.getHours()>=12;
    if(afterNoon)nowLocal.setDate(nowLocal.getDate()+1);
    const tzOff=nowLocal.getTimezoneOffset();
    const today=new Date(nowLocal.getTime()-tzOff*60000).toISOString().slice(0,10);
    // эта заявка всегда курьерская (кнопка «Вызвать курьера» в кабинете) — если у партнёра именно
    // курьерский тариф стоит ровно 0, он оплачивает эту доставку сам отдельно, не через сумму
    // заказа. Почтовый тариф тут ни при чём — заявка не почтовая.
    const zeroTariffs=isExplicitZero(partner.tariff_courier);
    // «Оплачено отправителем» в карточке партнёра: заказ сразу с отметкой, получателю 0,
    // цена доставки — долгом партнёра (см. partnerSenderPays в js/01)
    const spay=partnerSenderPays(partner);
    const spayPrice=packageSizesFor(partner).S.courier;
    // строим заготовки заказов на клиенте (без pickup_id — его проставит функция)
    const orderRows=[];
    for(let i=0;i<cnt;i++){
      orderRows.push({
        code:String(Math.floor(1000000+Math.random()*9000000)),
        sender:partner.name,pickup_date:today,
        delivery_id:defaultCourierDeliveryId(),
        pickup_city_id:partner.city_id||null,
        sales_id:partner.sales_id||null,processor_id:partner.processor_id||null,
        order_sum:(zeroTariffs||spay)?0:(partner.tariff_courier||null),cost:(zeroTariffs||spay)?0:(partner.tariff_courier||0),
        paid_by_sender:zeroTariffs||spay,
        order_sum_orig:(zeroTariffs&&partner.direct_pay_amount!=null)?partner.direct_pay_amount:((spay&&spayPrice>0)?spayPrice:null),
        ...(spay?{sender_pay_via:'partner_self'}:{}),
        created_at:new Date().toISOString(),
      });
    }
    // доп. поля заявки (если новую придётся создать)
    const pickup_extra={
      district_id:partner.district_id||null,
      sales_id:partner.sales_id||null,processor_id:partner.processor_id||null,
      created_at:new Date().toISOString(),
    };
    const r=await callPartnerCabinet('call_courier',{orders:orderRows,pickup_extra,pickup_date:today});
    if(r.error)throw new Error(r.error);
    if(btn){btn.disabled=false;btn.textContent='📦 Вызвать курьера';}
    const tomorrow=!bar&&((r.courier_tomorrow!=null)?r.courier_tomorrow:afterNoon); // сервер точнее (не зависит от часов браузера)
    alert(bar
      ? '✅ Заявка создана!\n\nКурьер заберёт посылки СЕГОДНЯ.'
      : tomorrow
      ? '✅ Заявка создана!\n\nСейчас после 12:00 — курьер заберёт посылки ЗАВТРА.'
      : '✅ Заявка создана!\n\nСейчас до 12:00 — курьер заберёт посылки СЕГОДНЯ.');
    partnerFillOrders(partner,r.orders||[]);
  }catch(e){
    if(btn){btn.disabled=false;btn.textContent='📦 Вызвать курьера';}
    alert('Не удалось создать: '+(e&&e.message||e));
  }
}
// (счётчик заявки пересчитывается внутри функции call_courier)
async function syncPickupOrdersCount(pickupId){/* больше не нужно на клиенте */}

// общий HTML полей одного заказа (используется и при создании, и при редактировании)
// первый курьерский / первый почтовый тип из справочника
function defaultCourierDeliveryId(){const d=(S.delivery||[]).find(x=>/курьер/i.test(x.name||''));return d?d.id:null;}
function defaultMailDeliveryId(){const d=(S.delivery||[]).find(x=>!/курьер/i.test(x.name||''));return d?d.id:null;}

function courierCitiesSorted(){return (S.courier_cities||[]).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function partnerOrderFieldsHtml(o,i){
  // почтовый, если у заказа выбран не-курьерский тип доставки
  const isMail=o.delivery_id?!isCourierDelivery(o.delivery_id):false;
  return `<div class="pfill-card" data-ord="${o.id}">
    <div class="pfill-h">${i!=null?('Заказ '+(i+1)+' · '):''}#${esc(o.code)}
      <button type="button" class="pfill-print" data-printlbl="${o.id}">🖨 Этикетка на пакет</button></div>
    <div class="pfill-note">Распечатайте и приклейте на пакет ДО того, как отдадите его курьеру — это единственный способ отличить одинаковые запечатанные пакеты друг от друга.</div>
    <label class="pfill-l">Штрих-код (если на пакете уже есть свой — отсканируйте)</label>
    <div class="pfill-track">
      <input id="trk_${o.id}" value="${esc(o.track||'')}" placeholder="Необязательно, если клеите нашу этикетку">
      <button type="button" class="pfill-scan" data-scan="${o.id}">📷 Скан</button>
    </div>
    <label class="pfill-l">Тип доставки</label>
    <div class="pfill-delivery">
      <label class="pfill-check"><input type="checkbox" id="cour_chk_${o.id}" data-courchk="${o.id}" ${!isMail?'checked':''}> 🚚 Курьерская доставка</label>
      <label class="pfill-check"><input type="checkbox" id="mail_${o.id}" data-mailchk="${o.id}" ${isMail?'checked':''}> ✉️ Почтовая доставка</label>
    </div>
    <div class="pfill-cour" id="cour_${o.id}" style="${isMail?'display:none':''}">
      <div class="pfill-cour-h">🚚 Курьерская доставка по городам:</div>
      <div class="pfill-cour-list">${courierCitiesSorted().map(c=>esc(c.name)).join(' · ')||'список городов пуст'}</div>
      <div class="pfill-cour-note">В эти города мы доставляем курьерской службой. Остальные направления — отметьте «Почтовая доставка».</div>
    </div>
    <label class="pfill-l">Комментарий</label>
    <textarea id="cmt_${o.id}" class="pfill-area" placeholder="Укажите: ФИО · Город · Адрес · Номер телефона" rows="5">${esc(o.comment||'')}</textarea>
    <div class="pfill-hint">Можно скопировать данные из переписки (например, WhatsApp) и вставить сюда. Обязательно указать: ФИО получателя, город, адрес, номер телефона.</div>
  </div>`;
}
// две взаимоисключающие галочки: курьерская / почтовая. Источник правды — «Почтовая»
function partnerToggleMail(oid){
  const mail=$('mail_'+oid);const cour=$('cour_chk_'+oid);const box=$('cour_'+oid);
  if(!mail)return;
  if(cour)cour.checked=!mail.checked; // курьерская = противоположность почтовой
  if(box)box.style.display=mail.checked?'none':'';
}
// клик по «Курьерская» — снимает «Почтовая» и наоборот
function partnerToggleCourier(oid){
  const mail=$('mail_'+oid);const cour=$('cour_chk_'+oid);
  if(mail&&cour)mail.checked=!cour.checked;
  partnerToggleMail(oid);
}
// печать этикетки заказа для партнёра — код заказа крупно + штрихкод-полоски, наклеить на пакет ДО отдачи курьеру.
// Это и есть тот самый идентификатор, по которому курьер потом отличит одинаковые запечатанные пакеты друг от друга.
function printPartnerOrderLabel(o,partner){
  if(!o)return;
  const code=String(o.code||'');
  const bars=code.split('').map(d=>{const w=(2.3+(parseInt(d,10)%3)*1.5).toFixed(2);return `<span style="display:inline-block;width:${w}mm;height:100%;background:#000;margin-right:0.4mm"></span>`;}).join('');
  const body=`
    <div class="wh-label" id="whLabelPrint" style="height:44mm">
      <div class="wh-label-name">${esc(partner&&partner.name||'')}</div>
      <div class="wh-label-bars">${bars}</div>
      <div class="wh-label-code" style="font-size:5.5mm">${esc(code)}</div>
      <div class="wh-label-sku">Заказ · наклеить на пакет</div>
    </div>
    <div class="hint" style="text-align:center;margin-top:8px">Размер этикетки: 58×40 мм. Приклейте на пакет ДО передачи курьеру — курьер отличает одинаковые пакеты именно по этому коду.</div>
    <div style="text-align:center;margin-top:10px"><button class="btn primary" onclick="window.print()">🖨 Печать</button></div>`;
  showInfo(`Этикетка заказа #${esc(code)}`,body);
}
// собрать значения полей одного заказа для сохранения
// разбирает свободный текст «ФИО · Город · Адрес · Телефон», который вводит партнёр, на отдельные
// поля — иначе они оставались пустыми в самом заказе (а печатаются на бланках/накладных именно из них,
// не из комментария)
function parsePartnerComment(text){
  text=(text||'').trim();
  if(!text)return{client:'',phone:'',address:''};
  // телефон — ищем похожую на казахстанский номер последовательность цифр
  const phoneMatch=text.match(/(?:\+?7|8)?[\s\-\(]*\d{3}[\s\-\)]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}/);
  let phone='';
  if(phoneMatch){
    phone=phoneMatch[0].replace(/\D/g,'');
    if(phone.length===11)phone=phone.slice(1); // убираем код страны 7/8, оставляем 10 цифр
  }
  const rest=phoneMatch?text.replace(phoneMatch[0],' '):text;
  // делим на куски по типичным разделителям, которые просим использовать в подсказке (· , ; перенос строки)
  const parts=rest.split(/[·\n,;]+/).map(s=>s.trim()).filter(Boolean);
  // ФИО — первый кусок, где есть буквы и он не похож на «г. .../ул. .../мкр ...»
  let client='';
  const nameIdx=parts.findIndex(p=>/[A-Za-zА-Яа-яЁё]{2,}/.test(p)&&!/^(г\.|город|ул\.|улица|мкр|дом|кв\.|пос\.)/i.test(p));
  if(nameIdx>=0){client=parts[nameIdx];parts.splice(nameIdx,1);}
  const address=parts.join(', ');
  return{client,phone,address};
}
function partnerCollectFields(o){
  const isMail=!!(($('mail_'+o.id)||{}).checked);
  const delivery_id=isMail?defaultMailDeliveryId():defaultCourierDeliveryId();
  const comment=(($('cmt_'+o.id)||{}).value||'').trim();
  const parsed=parsePartnerComment(comment);
  return {
    delivery_id:delivery_id,
    track:(($('trk_'+o.id)||{}).value||'').trim(),
    comment:comment,
    client:parsed.client||o.client||'',
    phone:parsed.phone||o.phone||'',
    address:parsed.address||o.address||'',
  };
}

// экран заполнения сразу нескольких новых заказов
function partnerFillOrders(partner,orders){
  document.body.innerHTML=`
  <div class="pcab">
    <div class="pcab-top"><div class="pcab-brand">
      <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
      <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">Заполните ${orders.length} заказ(ов)</div></div>
    </div></div>
    <div id="pfill" class="pcab-list"></div>
    <button class="pcab-call" id="pfillDone">Готово</button>
    <button class="pcab-call pcab-ghost" id="pfillBack">← В кабинет</button>
  </div>
  <div id="scanOverlay" class="scan-ov" style="display:none">
    <div class="scan-box"><div id="scanReader"></div>
      <button class="pcab-call pcab-ghost" id="scanCancel" style="margin-top:12px">Отмена</button>
    </div>
  </div>`;
  const wrap=$('pfill');
  const renderCards=()=>{
    const warn=(S.delivery||[]).length?'':`<div class="pcab-lockmsg" style="background:#fdf3d6;border-color:#e3cf9c;color:#8a5a12">Типы доставки не загрузились. <button type="button" id="reloadDirs" style="margin-left:6px;border:none;background:var(--rust);color:#fff;border-radius:8px;padding:4px 10px;font-weight:600">Загрузить ещё раз</button></div>`;
    wrap.innerHTML=warn+orders.map((o,i)=>partnerOrderFieldsHtml(o,i)).join('');
    wrap.querySelectorAll('[data-mailchk]').forEach(c=>c.onchange=()=>partnerToggleMail(c.dataset.mailchk));
    wrap.querySelectorAll('[data-courchk]').forEach(c=>c.onchange=()=>partnerToggleCourier(c.dataset.courchk));
    wrap.querySelectorAll('[data-scan]').forEach(b=>{
      b.onclick=()=>startScan(code=>{const inp=$('trk_'+b.dataset.scan);if(inp)inp.value=code;});
    });
    wrap.querySelectorAll('[data-printlbl]').forEach(b=>{
      b.onclick=()=>printPartnerOrderLabel(orders.find(x=>x.id===b.dataset.printlbl),partner);
    });
    const rb=$('reloadDirs');
    if(rb)rb.onclick=async()=>{rb.textContent='Загрузка…';rb.disabled=true;await loadPartnerDirs();renderCards();};
  };
  renderCards();
  $('scanCancel').onclick=stopScan;
  $('pfillBack').onclick=()=>renderPartnerCabinet(partner);
  $('pfillDone').onclick=async()=>{
    const btn=$('pfillDone');btn.disabled=true;btn.textContent='Сохраняем…';
    try{
      for(const o of orders){
        const r=await callPartnerCabinet('update_order',{order_id:o.id,fields:partnerCollectFields(o)});
        if(r.error)throw new Error(r.error);
      }
      alert('Заказы сохранены! Курьер заберёт посылки.');
      renderPartnerCabinet(partner);
    }catch(e){
      btn.disabled=false;btn.textContent='Готово';
      alert('Ошибка сохранения: '+(e&&e.message||e));
    }
  };
}

// экран редактирования ОДНОГО существующего заказа (по тапу из списка)
function partnerEditOrder(partner,orderId){
  const o=(partner.__orders||[]).find(x=>x.id===orderId);
  if(!o)return;
  const collected=partnerOrderCollected(o);
  document.body.innerHTML=`
  <div class="pcab">
    <div class="pcab-top"><div class="pcab-brand">
      <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
      <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">${collected?'Просмотр заказа':'Редактирование заказа'} #${esc(o.code)}</div></div>
    </div></div>
    ${collected?'<div class="pcab-lockmsg">🔒 Курьер уже забрал этот заказ — редактирование недоступно.</div>':''}
    <div id="pfill" class="pcab-list"></div>
    ${collected?'':'<button class="pcab-call" id="peditSave">Сохранить</button>'}
    <button class="pcab-call pcab-ghost" id="peditBack">← К списку</button>
  </div>
  <div id="scanOverlay" class="scan-ov" style="display:none">
    <div class="scan-box"><div id="scanReader"></div>
      <button class="pcab-call pcab-ghost" id="scanCancel" style="margin-top:12px">Отмена</button>
    </div>
  </div>`;
  $('pfill').innerHTML=partnerOrderFieldsHtml(o,null);
  // печать этикетки доступна всегда, даже после того, как курьер забрал заказ
  $('pfill').querySelectorAll('[data-printlbl]').forEach(b=>{b.onclick=()=>printPartnerOrderLabel(o,partner);});
  // если забран — блокируем все поля
  if(collected){
    $('pfill').querySelectorAll('input,select,button.pfill-scan').forEach(el=>el.disabled=true);
  }else{
    $('pfill').querySelectorAll('[data-mailchk]').forEach(c=>c.onchange=()=>partnerToggleMail(c.dataset.mailchk));
    $('pfill').querySelectorAll('[data-courchk]').forEach(c=>c.onchange=()=>partnerToggleCourier(c.dataset.courchk));
    $('pfill').querySelectorAll('[data-scan]').forEach(b=>{
      b.onclick=()=>startScan(code=>{const inp=$('trk_'+b.dataset.scan);if(inp)inp.value=code;});
    });
  }
  if($('scanCancel'))$('scanCancel').onclick=stopScan;
  $('peditBack').onclick=()=>renderPartnerCabinet(partner);
  if($('peditSave'))$('peditSave').onclick=async()=>{
    const btn=$('peditSave');btn.disabled=true;btn.textContent='Сохраняем…';
    try{
      const upd=partnerCollectFields(o);
      const r=await callPartnerCabinet('update_order',{order_id:o.id,fields:upd});
      if(r.error)throw new Error(r.error);
      if(r.order)Object.assign(o,r.order);
      alert('Заказ сохранён.');
      renderPartnerCabinet(partner);
    }catch(e){
      btn.disabled=false;btn.textContent='Сохранить';
      alert('Ошибка сохранения: '+(e&&e.message||e));
    }
  };
}


let _scanner=null;
function startScan(onResult){
  const ov=$('scanOverlay');if(!ov)return;
  ov.style.display='flex';
  if(typeof Html5Qrcode==='undefined'){alert('Сканер не загрузился, введите трек вручную');ov.style.display='none';return;}
  _scanner=new Html5Qrcode('scanReader');
  _scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:250,height:150}},
    decoded=>{onResult(decoded);stopScan();},
    ()=>{}
  ).catch(e=>{alert('Не удалось открыть камеру: '+e);ov.style.display='none';});
}
function stopScan(){
  const ov=$('scanOverlay');
  if(_scanner){_scanner.stop().then(()=>{_scanner.clear();_scanner=null;}).catch(()=>{_scanner=null;});}
  if(ov)ov.style.display='none';
}