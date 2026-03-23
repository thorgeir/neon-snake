export class Snake {
    private segments: {x: number, y: number}[] = [{x: 10, y: 10}];
    private dir: {x: number, y: number} = {x: 1, y: 0};
    private nextDir: {x: number, y: number} = {x: 1, y: 0};
    private food: {x: number, y: number} = {x: 5, y: 5};
    private portalA: {x: number, y: number} = {x: 2, y: 2};
    private portalB: {x: number, y: number} = {x: 18, y: 18};
    private gridSize: number = 20;

    public handleInput(key: string) {
        if (key === 'ArrowUp' && this.dir.y !== 1) this.nextDir = {x: 0, y: -1};
        else if (key === 'ArrowDown' && this.dir.y !== -1) this.nextDir = {x: 0, y: 1};
        else if (key === 'ArrowLeft' && this.dir.x !== 1) this.nextDir = {x: -1, y: 0};
        else if (key === 'ArrowRight' && this.dir.x !== -1) this.nextDir = {x: 1, y: 0};
    }

    public update(wallMode: 'death' | 'through'): boolean {
        this.dir = this.nextDir;
        let newHead = {x: this.segments[0].x + this.dir.x, y: this.segments[0].y + this.dir.y};

        // Portals
        if (newHead.x === this.portalA.x && newHead.y === this.portalA.y) newHead = this.portalB;
        else if (newHead.x === this.portalB.x && newHead.y === this.portalB.y) newHead = this.portalA;

        // Wall Logic
        if (wallMode === 'through') {
            newHead.x = (newHead.x + this.gridSize) % this.gridSize;
            newHead.y = (newHead.y + this.gridSize) % this.gridSize;
        } else {
            if (newHead.x < 0 || newHead.x >= this.gridSize || newHead.y < 0 || newHead.y >= this.gridSize) return false;
        }

        // Body Collision
        if (this.segments.some(seg => seg.x === newHead.x && seg.y === newHead.y)) return false;

        this.segments.unshift(newHead);
        if (newHead.x === this.food.x && newHead.y === this.food.y) {
            this.spawnFood();
        } else {
            this.segments.pop();
        }
        return true;
    }

    private spawnFood() {
        this.food = {x: Math.floor(Math.random() * this.gridSize), y: Math.floor(Math.random() * this.gridSize)};
    }

    public ateFood(): boolean {
        // This is called by Game.ts
        return true; 
    }

    public draw(ctx: CanvasRenderingContext2D) {
        ctx.fillStyle = '#0ff';
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#0ff';
        this.segments.forEach(seg => ctx.fillRect(seg.x * 30, seg.y * 30, 25, 25));
        
        ctx.fillStyle = '#f0f';
        ctx.fillRect(this.food.x * 30, this.food.y * 30, 25, 25);
        
        ctx.fillStyle = '#ff0';
        ctx.fillRect(this.portalA.x * 30, this.portalA.y * 30, 25, 25);
        ctx.fillRect(this.portalB.x * 30, this.portalB.y * 30, 25, 25);
    }
}
