function initTheme() {
  const saved = localStorage.getItem("supermart-theme") || "light";
  document.documentElement.dataset.theme = saved;
  updateThemeLabel();
  document.getElementById("themeToggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("supermart-theme", next);
    updateThemeLabel();
  });
}
function updateThemeLabel() {
  const dark = document.documentElement.dataset.theme === "dark";
  document.getElementById("themeLabel").textContent = dark ? "Light Mode" : "Dark Mode";
}
function exportDB() {
  let url;
  try {
    const blob = new Blob([JSON.stringify(DB,null,2)], { type:"application/json" });
    const link=document.createElement("a");
    url=URL.createObjectURL(blob);
    link.href=url;
    link.download=`supermart-backup-${now()}.json`;
    link.click();
    return true;
  } catch (error) {
    console.error("Could not export backup.", error);
    toast(`Could not export backup: ${error.message}`,"error");
    return false;
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
function importDB(file) {
  if (!file) return;
  const reader=new FileReader();
  reader.onload=()=>{
    let imported;
    try {
      imported = validateDB(JSON.parse(reader.result));
    } catch (error) {
      toast(`Backup was not imported: ${error.message}`,"error");
      return;
    }
    const previous = DB;
    DB = imported;
    try {
      saveDB();
    } catch (error) {
      DB = previous;
      toast(`Backup was not imported: ${error.message}`,"error");
      return;
    }
    navigate(location.hash.slice(1)||"dashboard");
    toast("Backup imported","success");
  };
  reader.onerror=()=>toast("Could not read the selected backup file.","error");
  reader.readAsText(file);
}
