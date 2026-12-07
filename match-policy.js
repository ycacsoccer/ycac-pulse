/* Match classification and the standard participation rates for non-members. */
(() => {
  function officialStatus(match = {}) {
    if (typeof match.is_official === "boolean") return match.is_official;
    if (match.competition === "TML Division 3") return true;
    if (match.competition === "Friendly Match") return false;
    return null;
  }

  function statusKey(match) {
    const official = officialStatus(match);
    if (official === null) return "matchTypeUnknown";
    return official ? "matchTypeOfficial" : "matchTypeUnofficial";
  }

  function nonMemberRates(match) {
    const official = officialStatus(match);
    return { student: 500, nonStudent: official === null ? null : official ? 1000 : 500 };
  }

  function participationFee(player, match) {
    if (player?.is_ycac_member !== false) return null;
    const { student, nonStudent } = nonMemberRates(match);
    if (player.is_student === true) return student;
    if (player.is_student === false || student === nonStudent) return nonStudent;
    return null;
  }

  function feeForAppearance(player, match, minutes) {
    if (player?.is_ycac_member === true) return { amount: 0, reason: "member" };
    if (player?.is_ycac_member !== false) return { amount: null, reason: "membershipUnknown" };
    if (Number.isInteger(minutes) && minutes >= 0 && minutes < 30) return { amount: 0, reason: "waived" };
    const amount = participationFee(player, match);
    return { amount, reason: amount === null ? "rateUnknown" : "standard" };
  }

  const api = { officialStatus, statusKey, nonMemberRates, participationFee, feeForAppearance };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.YCACMatchPolicy = api;
})();
