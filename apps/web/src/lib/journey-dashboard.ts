export function rate(n:number,d:number){
 return d>0?(100*n/d).toLocaleString("vi-VN",{maximumFractionDigits:2})+"%":"Chưa đủ dữ liệu"
}
