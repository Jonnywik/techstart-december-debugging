const books = [
  { title: "The Design of Everyday Things", author: "Don Norman", status: "Available" },
  { title: "Introduction to Algorithms", author: "Thomas H. Cormen", status: "Borrowed", featured: true },
  { title: "Noli Me Tangere", author: "Jos\u00E9 Rizal", status: "Available" },
  { title: "A Brief History of Time", author: "Stephen Hawking", status: "Borrowed" },
  { title: "The Little Prince", author: "Antoine de Saint-Exup\u00E9ry", status: "Available" }
];
const list = document.querySelector("#book-list");
const search = document.querySelector("#search");
const empty = document.querySelector("#empty");

function render() {
  const query = search.value.trim().toLowerCase();
  const visible = books.filter(book => `${book.title} ${book.author}`.toLowerCase().includes(query));
  list.innerHTML = visible.map(book => `<tr class="${book.featured ? "featured" : ""}"><td><span class="title">${book.title}</span></td><td>${book.author}</td><td><span class="status ${book.status.toLowerCase()}">${book.status}</span></td><td>${book.status === "Available" ? '<button type="button">Borrow</button>' : "\u2014"}</td></tr>`).join("");
  empty.hidden = visible.length > 0;
  list.querySelectorAll("button").forEach(button => button.addEventListener("click", () => {
    const title = button.closest("tr").cells[0].textContent;
    const book = books.find(book => book.title === title);
    book.status = "Borrowed";
    render();
  }));
}
search.addEventListener("input", render);
render();
