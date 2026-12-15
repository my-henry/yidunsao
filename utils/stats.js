function noteSkip(stats, reason) {
    if (!stats) return;
    stats.set(reason, (stats.get(reason) || 0) + 1);
}

module.exports = {
    noteSkip
};
