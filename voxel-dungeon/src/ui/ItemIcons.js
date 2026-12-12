const patterns = {
  coin: ['..ggg..', '.gglgg.', 'ggllggg', 'glggggg', 'glgggdg', '.gggdg.', '..ggg..'],
  fist: ['.lll...', 'lllll..', 'lllld..', 'llllld.', '.llldd.', '.wwddd.', '.wwww..'],
  knife: ['.....l.', '....ll.', '...lss.', '..lss..', '.wss...', '.ww....', 'w......'],
  sword: ['.....ll', '....lss', '...lss.', 'g.lss..', '.gss...', '.wg....', 'w..g...'],
  greatsword: ['....lll', '...llss', '..llsgs', 'gllsgs.', '.gsgs..', '.wg....', 'w..g...'],
  potion: ['..www..', '...s...', '..sss..', '.svvvs.', 'svlvvvs', 'svvvdvs', '.sssss.'],
  helmet: ['..lll..', '.llsss.', 'lssssss', 'lsddssd', 'lsd.dsd', '.sd.ds.', '.......'],
  chest: ['ss...ss', 'lss.sss', 'lssssss', '.lsdss.', '.lsdss.', '.sssss.', '.ddddd.'],
  legs: ['.lllll.', '.lssss.', '.lssss.', '.ls.ss.', '.ls.ss.', '.ls.ss.', '.dd.dd.'],
  boots: ['.ww.ww.', '.ww.ww.', '.ww.ww.', '.wd.wd.', 'wwdwwd.', 'ddd.dd.', '.......'],
  charm: ['..www..', '.w...w.', '.w.g.w.', '..glg..', '..ggg..', '...g...', '.......'],
  scrap: ['.......', '.lss...', '.ssd.l.', '..ddsl.', '...ssd.', '..sdd..', '.......'],
};

const colors = { g: '#d3a354', l: '#f4dac1', d: '#91614c', s: '#9babb9', w: '#895b43', v: '#75c6a0' };
const icons = new Map();

export function iconFor(name) {
  if (!icons.has(name)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 9;
    const ctx = canvas.getContext('2d');
    patterns[name].forEach((line, y) => [...line].forEach((pixel, x) => {
      if (pixel === '.') return;
      ctx.fillStyle = colors[pixel];
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }));
    icons.set(name, canvas.toDataURL());
  }
  return icons.get(name);
}
