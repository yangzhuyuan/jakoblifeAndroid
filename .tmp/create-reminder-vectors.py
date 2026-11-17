from pathlib import Path
out=Path('static/reminders');out.mkdir(parents=True,exist_ok=True)
defs='<defs><linearGradient id="blue" x2=".9" y2="1"><stop stop-color="#00c3ff"/><stop offset="1" stop-color="#006aff"/></linearGradient><linearGradient id="gold" x2=".8" y2="1"><stop stop-color="#ffe584"/><stop offset="1" stop-color="#ffb51b"/></linearGradient><linearGradient id="pale" x2="1" y2="1"><stop stop-color="#ffe4a0"/><stop offset="1" stop-color="#fff8e9"/></linearGradient></defs>'
pill='<g transform="rotate(43 32 32)"><rect x="21" y="8" width="22" height="48" rx="11" fill="white" stroke="#b4770d" stroke-width="2"/><path d="M22 31V20a10 10 0 0 1 20 0v11Z" fill="url(#gold)"/><path d="M22 32h20" stroke="#b4770d" stroke-width="1.4"/><path d="M25 24v-5a7 7 0 0 1 7-7" fill="none" stroke="#fff4bd" stroke-width="2.5" stroke-linecap="round"/></g>'
calendar='<rect x="12" y="13" width="47" height="44" rx="8" fill="url(#blue)"/><rect x="18" y="25" width="35" height="26" rx="3" fill="white"/><path d="M25 9v12M46 9v12" stroke="#008cff" stroke-width="7" stroke-linecap="round"/><path d="m27 37 6 6 12-13" fill="none" stroke="#008dff" stroke-width="5" stroke-linecap="square"/>'
bell='<g fill="url(#gold)" stroke="#eea812" stroke-width=".6"><path d="M4 47v-6q0-10 9-10t9 10v6l4 6H0Z"/><rect x="10" y="26" width="6" height="8" rx="3"/><path d="M8 55h10a5 5 0 0 1-10 0"/></g>'
icons={
 'bp':'<circle cx="32" cy="32" r="31" fill="url(#blue)"/><path d="M32 49C21 41 10 31 13 23c3-9 15-9 19-1 4-8 16-8 19 1 3 8-8 18-19 26" fill="white"/><path d="M11 32h12l4-7 6 15 5-11 4 5h12" fill="none" stroke="#09b8ee" stroke-width="2" stroke-linejoin="round"/>',
 'medication':'<circle cx="32" cy="32" r="31" fill="url(#pale)"/>'+pill,'pill':pill,'calendar':calendar,'health':calendar+bell,
 'dose':'<g transform="rotate(43 32 32)" fill="none" stroke="#008fff" stroke-width="4"><rect x="21" y="9" width="22" height="46" rx="11"/><path d="M21 32h22"/></g>',
 'clock':'<g fill="none" stroke="#008fff" stroke-width="4" stroke-linecap="round"><circle cx="32" cy="32" r="24"/><path d="M32 17v16l11 7"/></g>',
 'repeat':'<g fill="none" stroke="#008fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="14" width="46" height="42" rx="3"/><path d="M9 26h46M21 7v14M43 7v14m-21 20 7 6 13-14"/></g>',
 'analysis':'<path d="M6 38h12v20H6Zm20-14h12v34H26ZM46 8h12v50H46Z" fill="#0098ff"/>',
 'bulb':'<path d="M22 44C5 28 18 9 32 9s27 19 10 35l-4 5H26Z" fill="url(#gold)" stroke="#e5a814" stroke-width="2"/><path d="M26 50h12v7H26Zm3 10h6" fill="#6488a0" stroke="#6488a0" stroke-width="2"/><path d="M32 1v4M9 12l4 3M2 31h7M55 31h7M51 14l4-3" stroke="#f0bb2d" stroke-width="2"/>',
 'bp-hero':'<path d="M1 35h12l5-7 6 17 9-32 10 38 7-16h12M105 35h13l5-7 6 17 9-32 10 38 7-16h24" fill="none" stroke="#9dd8f1" stroke-width="2.5"/><rect x="72" y="6" width="37" height="35" rx="8" fill="#f5fcff" stroke="#178dcc" stroke-width="2"/><path d="M90 31c-8-5-16-12-12-18 3-4 10-4 12 1 3-5 10-5 13-1 4 6-5 13-13 18" fill="#f34e6b"/><path d="M78 22h8l3-7 4 13 3-7h8" fill="none" stroke="white" stroke-width="1.3"/><path d="M89 41v11q0 7-10 4l-12-3" fill="none" stroke="#087cac" stroke-width="3"/><path d="m61 32 14-3q8-1 10 10l2 13-23 4Z" fill="#0584c4" stroke="#096590"/><ellipse cx="62" cy="44" rx="9" ry="13" fill="#005f9b" stroke="#1697ce" stroke-width="2"/><ellipse cx="62" cy="44" rx="4" ry="9" fill="#03446a"/>'}
for name,body in icons.items():
    view='0 0 180 64' if name=='bp-hero' else '0 0 64 64'
    (out/(name+'.svg')).write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view+'">'+defs+body+'</svg>',encoding='utf-8')
print('Wrote',len(icons),'reminder vector assets')
