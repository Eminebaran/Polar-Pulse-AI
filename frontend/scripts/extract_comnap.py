"""COMNAP Antarctic Facilities (PolarGeospatialCenter/comnap-antarctic-facilities) CSV'sinden
harita alanındaki açık tesisleri çıkarır.
Kullanım: python3 scripts/extract_comnap.py <COMNAP_Antarctic_Facilities_Master.csv>  -> src/sim2/comnap.json
"""
import csv, json, sys, pathlib

BBOX = dict(w=-71.5, e=-55.0, s=-68.8, n=-60.3)
TR = {'Station': 'İstasyon', 'Camp': 'Kamp', 'Refuge': 'Sığınak', 'Laboratory': 'Laboratuvar', 'Airfield Camp': 'Havaalanı kampı'}
SEASON = {'Year-Round': 'Yıl boyu', 'Seasonal': 'Yaz dönemi'}
COUNTRY = {'Argentina': 'Arjantin', 'Brazil': 'Brezilya', 'Bulgaria': 'Bulgaristan', 'Chile': 'Şili', 'China': 'Çin',
           'Czech Republic': 'Çekya', 'Ecuador': 'Ekvador', 'Germany': 'Almanya', 'Netherlands': 'Hollanda', 'Peru': 'Peru',
           'Poland': 'Polonya', 'Republic of Korea': 'Güney Kore', 'Russia': 'Rusya', 'Spain': 'İspanya', 'Türkiye': 'Türkiye',
           'Ukraine': 'Ukrayna', 'United Kingdom': 'Birleşik Krallık', 'United States': 'ABD', 'Uruguay': 'Uruguay'}

rows = csv.DictReader(open(sys.argv[1], encoding='utf-8-sig'))
out = []
for r in rows:
    try:
        lat, lon = float(r['Latitude (DD)']), float(r['Longitude (DD)'])
    except ValueError:
        continue
    if r['Status'] != 'Open' or not (BBOX['s'] <= lat <= BBOX['n'] and BBOX['w'] <= lon <= BBOX['e']):
        continue
    name = r['English Name'].strip().replace('Antartic', 'Antarctic')
    out.append({
        'id': 'c' + r['Record ID#'], 'name': name, 'country': COUNTRY.get(r['Operator (primary)'], r['Operator (primary)']),
        'type': TR.get(r['Type'], r['Type']), 'season': SEASON.get(r['Seasonality'], r['Seasonality']),
        'yearRound': r['Seasonality'] == 'Year-Round', 'pop': int(r['Peak Population']) if r['Peak Population'].strip() else None,
        'est': r['Year Established'] or None, 'lat': round(lat, 5), 'lon': round(lon, 5),
    })
out.sort(key=lambda s: s['name'])
dst = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'sim2' / 'comnap.json'
json.dump({'source': 'COMNAP Antarctic Facilities (github.com/PolarGeospatialCenter/comnap-antarctic-facilities)',
           'retrieved': '2026-12-11', 'facilities': out}, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'tesis ->', dst)
