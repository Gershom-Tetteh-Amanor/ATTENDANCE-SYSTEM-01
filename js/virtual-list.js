//cat > js/virtual-list.js << 'EOF'//
/* virtual-list.js — Virtual Scrolling for Large Lists (65K items) */
'use strict';

class VirtualList {
  constructor(container, options = {}) {
    this.container = container;
    this.itemHeight = options.itemHeight || 60;
    this.bufferSize = options.bufferSize || 5;
    this.renderItem = options.renderItem || ((item) => `<div>${item}</div>`);
    this.loadMore = options.loadMore || null;
    this.items = [];
    this.isLoading = false;
    this.hasMore = true;
    
    this.scrollTop = 0;
    this.visibleStart = 0;
    this.visibleEnd = 0;
    this.totalHeight = 0;
    
    this.init();
  }
  
  init() {
    this.container.style.position = 'relative';
    this.container.style.overflowY = 'auto';
    this.container.style.height = '100%';
    
    this.contentDiv = document.createElement('div');
    this.contentDiv.style.position = 'relative';
    this.container.appendChild(this.contentDiv);
    
    this.container.addEventListener('scroll', () => this.onScroll());
    this.onScroll();
  }
  
  setItems(items, hasMore = false) {
    this.items = items;
    this.hasMore = hasMore;
    this.totalHeight = this.items.length * this.itemHeight;
    this.contentDiv.style.height = `${this.totalHeight}px`;
    this.render();
  }
  
  appendItems(newItems, hasMore = false) {
    this.items = [...this.items, ...newItems];
    this.hasMore = hasMore;
    this.totalHeight = this.items.length * this.itemHeight;
    this.contentDiv.style.height = `${this.totalHeight}px`;
    this.render();
  }
  
  onScroll() {
    this.scrollTop = this.container.scrollTop;
    this.calculateVisibleRange();
    this.render();
    
    // Check if we need to load more
    const nearBottom = this.scrollTop + this.container.clientHeight >= this.totalHeight - 200;
    if (nearBottom && !this.isLoading && this.hasMore && this.loadMore) {
      this.loadMore();
    }
  }
  
  calculateVisibleRange() {
    this.visibleStart = Math.max(0, Math.floor(this.scrollTop / this.itemHeight) - this.bufferSize);
    this.visibleEnd = Math.min(
      this.items.length,
      Math.ceil((this.scrollTop + this.container.clientHeight) / this.itemHeight) + this.bufferSize
    );
  }
  
  render() {
    const startOffset = this.visibleStart * this.itemHeight;
    const visibleItems = this.items.slice(this.visibleStart, this.visibleEnd);
    
    this.contentDiv.innerHTML = `
      <div style="position: absolute; top: ${startOffset}px; left: 0; right: 0;">
        ${visibleItems.map((item, i) => this.renderItem(item, this.visibleStart + i)).join('')}
      </div>
    `;
  }
  
  showLoading() {
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'loading-more';
    loadingDiv.innerHTML = '<div class="spin"></div> Loading more...';
    this.container.appendChild(loadingDiv);
    setTimeout(() => loadingDiv.remove(), 1000);
  }
  
  clear() {
    this.items = [];
    this.totalHeight = 0;
    this.contentDiv.innerHTML = '';
    this.contentDiv.style.height = '0px';
  }
}

window.VirtualList = VirtualList;
console.log('[VirtualList] Loaded');
//EOF//
